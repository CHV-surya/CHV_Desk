import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Users,
  UserPlus,
  UserMinus,
  Edit2,
  Check,
  Search,
  Loader2,
  AlertCircle,
  Shield,
} from 'lucide-react';
import { chatApi } from '../../lib/chatApi';
import { AuthorizedChatUser, ChatMember, ChatRoom } from '../../types/chat';

interface ChatGroupInfoDrawerProps {
  room: ChatRoom;
  onClose: () => void;
  onRoomUpdated: (room: ChatRoom) => void;
}

export const ChatGroupInfoDrawer: React.FC<ChatGroupInfoDrawerProps> = ({
  room,
  onClose,
  onRoomUpdated,
}) => {
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit group name/description state
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState(room.name || room.displayName);
  const [editDescription, setEditDescription] = useState(room.description || '');
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  // Add members state (owner only)
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [candidates, setCandidates] = useState<AuthorizedChatUser[]>([]);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setIsLoadingMembers(true);
    setError(null);
    try {
      const list = await chatApi.getRoomMembers(room.id);
      setMembers(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load group members.');
    } finally {
      setIsLoadingMembers(false);
    }
  }, [room.id]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!showAddPicker || !room.isGroupOwner) return;
    let cancelled = false;
    setIsLoadingCandidates(true);
    chatApi
      .searchUsers({ search: debouncedSearch || undefined, purpose: 'group', page: 1, limit: 20 })
      .then((res) => {
        if (!cancelled) setCandidates(res.users);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Failed to load eligible employees.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCandidates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showAddPicker, debouncedSearch, room.isGroupOwner]);

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editName.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }
    setIsSavingMeta(true);
    setError(null);
    try {
      const res = await chatApi.updateGroupRoom(room.id, {
        name: editName.trim(),
        description: editDescription.trim() || null,
      });
      if (res.room) onRoomUpdated(res.room);
      setMembers(res.members);
      setIsEditingMeta(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to update group details.');
    } finally {
      setIsSavingMeta(false);
    }
  };

  const handleAddMember = async (targetUserId: string) => {
    if (busyUserId) return;
    setBusyUserId(targetUserId);
    setError(null);
    try {
      const res = await chatApi.addGroupMembers(room.id, [targetUserId]);
      setMembers(res.members);
      if (res.room) onRoomUpdated(res.room);
    } catch (err: any) {
      setError(err?.message || 'Failed to add member.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemoveMember = async (targetUserId: string) => {
    if (busyUserId) return;
    setBusyUserId(targetUserId);
    setError(null);
    try {
      const res = await chatApi.removeGroupMember(room.id, targetUserId);
      setMembers(res.members);
      if (res.room) onRoomUpdated(res.room);
    } catch (err: any) {
      setError(err?.message || 'Failed to remove member.');
    } finally {
      setBusyUserId(null);
    }
  };

  const memberIds = new Set(members.map((m) => m.userId));
  const addableCandidates = candidates.filter((c) => !memberIds.has(c.id));

  return (
    <div className="absolute inset-0 z-30 bg-white flex flex-col animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#142653] text-white shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-4 h-4 text-blue-300 shrink-0" />
          <h3 className="text-sm font-bold truncate">Group Details &amp; Members</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Close group details"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {error && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Group Meta */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          {isEditingMeta ? (
            <form onSubmit={handleSaveMeta} className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={120}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-400 rounded-lg focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  maxLength={500}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingMeta(false)}
                  className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingMeta}
                  className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-extrabold text-slate-900 truncate">
                  {room.name || room.displayName}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {room.description || 'No description provided.'}
                </p>
              </div>
              {room.isGroupOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setEditName(room.name || room.displayName);
                    setEditDescription(room.description || '');
                    setIsEditingMeta(true);
                  }}
                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 shrink-0"
                  title="Edit group name & description"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Add Members Section (Owner Only) */}
        {room.isGroupOwner && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowAddPicker((v) => !v)}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{showAddPicker ? 'Hide Add Members' : 'Add Members from Your Departments'}</span>
            </button>

            {showAddPicker && (
              <div className="p-3 rounded-xl border border-blue-200/80 bg-blue-50/30 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search employees to add..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                {isLoadingCandidates ? (
                  <div className="py-3 text-center text-xs text-slate-400">Loading...</div>
                ) : addableCandidates.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-slate-500">
                    All eligible employees in your search are already members.
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {addableCandidates.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white border border-slate-200/70 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{c.fullName}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            @{c.username} • {c.departmentNames.join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyUserId === c.id}
                          onClick={() => handleAddMember(c.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 shrink-0"
                        >
                          {busyUserId === c.id ? 'Adding...' : 'Add'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Members List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Members ({members.length})
            </span>
          </div>

          {isLoadingMembers ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            </div>
          ) : (
            <div className="space-y-1.5">
              {members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-slate-200/80"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#142653] text-white flex items-center justify-center font-bold text-[11px] shrink-0">
                      {m.fullName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {m.fullName}
                        </span>
                        {m.memberRole === 'owner' && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                            <Shield className="w-2.5 h-2.5" />
                            Owner
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        @{m.username} • {m.role}
                      </p>
                    </div>
                  </div>

                  {room.isGroupOwner && m.memberRole !== 'owner' && (
                    <button
                      type="button"
                      disabled={busyUserId === m.userId}
                      onClick={() => handleRemoveMember(m.userId)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0 disabled:opacity-50"
                      title="Remove member"
                    >
                      {busyUserId === m.userId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserMinus className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
