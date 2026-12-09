import React, { useState, useEffect, useCallback } from 'react';
import { X, Search, Users, Check, Loader2, AlertCircle } from 'lucide-react';
import { chatApi } from '../../lib/chatApi';
import { AuthorizedChatUser, ChatRoom } from '../../types/chat';

interface ChatGroupModalProps {
  onClose: () => void;
  onGroupCreated: (room: ChatRoom) => void;
}

export const ChatGroupModal: React.FC<ChatGroupModalProps> = ({
  onClose,
  onGroupCreated,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [users, setUsers] = useState<AuthorizedChatUser[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<string, AuthorizedChatUser>>({});
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadUsers = useCallback(async (targetPage: number, query: string, append: boolean) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await chatApi.searchUsers({
        search: query || undefined,
        purpose: 'group',
        page: targetPage,
        limit: 15,
      });
      setUsers((prev) => (append ? [...prev, ...res.users] : res.users));
      setTotalPages(res.pagination.totalPages);
    } catch (err: any) {
      setError(err?.message || 'Failed to load department employees.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers(page, debouncedSearch, page > 1);
  }, [page, debouncedSearch, loadUsers]);

  const toggleUser = (user: AuthorizedChatUser) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[user.id]) {
        delete next[user.id];
      } else {
        next[user.id] = user;
      }
      return next;
    });
  };

  const selectedList = Object.values(selectedMap);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }
    if (selectedList.length === 0) {
      setError('Please select at least one employee to add to the group.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await chatApi.createGroupRoom({
        name: trimmedName,
        description: description.trim() || null,
        memberIds: selectedList.map((u) => u.id),
      });
      onGroupCreated(res.room);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create group chat.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-30 bg-white flex flex-col animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#142653] text-white shrink-0">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-300" />
          <h3 className="text-sm font-bold">Create Group Chat</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Close create group"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
        <div className="p-3.5 space-y-2.5 border-b border-slate-200 bg-slate-50/60 shrink-0">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Group Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="e.g. Q4 Client Delivery Team"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              placeholder="Short purpose of this group..."
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          {selectedList.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5 max-h-16 overflow-y-auto">
              {selectedList.map((u) => (
                <span
                  key={u.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] font-semibold"
                >
                  {u.fullName}
                  <button
                    type="button"
                    onClick={() => toggleUser(u)}
                    className="hover:text-blue-950"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employees in your assigned departments..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>
        </div>

        {/* Member Picker */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {isLoading && users.length === 0 ? (
            <div className="py-8 flex flex-col items-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              <span className="text-xs">Loading department employees...</span>
            </div>
          ) : users.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No eligible employees found in your assigned departments.
            </div>
          ) : (
            <>
              {users.map((u) => {
                const isSelected = Boolean(selectedMap[u.id]);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u)}
                    className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition-all ${
                      isSelected
                        ? 'bg-blue-50/80 border-blue-300'
                        : 'bg-white border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {u.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          @{u.username}
                          {u.departmentNames.length > 0 && ` • ${u.departmentNames.join(', ')}`}
                        </div>
                      </div>
                    </div>
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                      {u.role}
                    </span>
                  </button>
                );
              })}

              {page < totalPages && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3 py-1 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg"
                  >
                    {isLoading ? 'Loading...' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-semibold text-slate-500">
            {selectedList.length} selected (+ you as owner)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || name.trim().length < 2 || selectedList.length === 0}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Create Group</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
