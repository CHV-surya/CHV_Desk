import React, { useState, useEffect, useCallback } from 'react';
import { X, Search, Loader2, AlertCircle, MessageSquarePlus } from 'lucide-react';
import { chatApi } from '../../lib/chatApi';
import { AuthorizedChatUser, ChatRoom } from '../../types/chat';

interface ChatNewDirectModalProps {
  onClose: () => void;
  onSelectRoom: (room: ChatRoom) => void;
}

export const ChatNewDirectModal: React.FC<ChatNewDirectModalProps> = ({
  onClose,
  onSelectRoom,
}) => {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [users, setUsers] = useState<AuthorizedChatUser[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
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
        purpose: 'direct',
        page: targetPage,
        limit: 15,
      });
      setUsers((prev) => (append ? [...prev, ...res.users] : res.users));
      setTotalPages(res.pagination.totalPages);
    } catch (err: any) {
      setError(err?.message || 'Failed to search colleagues.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers(page, debouncedSearch, page > 1);
  }, [page, debouncedSearch, loadUsers]);

  const handleStartChat = async (targetUserId: string) => {
    if (startingUserId) return;
    setStartingUserId(targetUserId);
    setError(null);
    try {
      const room = await chatApi.createOrGetDirectRoom(targetUserId);
      onSelectRoom(room);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to start private conversation.');
    } finally {
      setStartingUserId(null);
    }
  };

  return (
    <div className="absolute inset-0 z-30 bg-white flex flex-col animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#142653] text-white shrink-0">
        <div className="flex items-center gap-2">
          <MessageSquarePlus className="w-4 h-4 text-blue-300" />
          <h3 className="text-sm font-bold">Start Private Chat</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Close new private chat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search */}
      <div className="p-3 border-b border-slate-200 bg-slate-50/70 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search authorized colleagues by name or username..."
            autoFocus
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>
      </div>

      {error && (
        <div className="mx-3 mt-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Results List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {isLoading && users.length === 0 ? (
          <div className="py-10 flex flex-col items-center gap-2 text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            <span className="text-xs">Loading authorized colleagues...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No authorized colleagues found matching your search.
          </div>
        ) : (
          <>
            {users.map((u) => {
              const isStarting = startingUserId === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={Boolean(startingUserId)}
                  onClick={() => handleStartChat(u.id)}
                  className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200/80 hover:border-blue-300 hover:bg-blue-50/50 transition-all text-left disabled:opacity-60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[#142653] text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {u.fullName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {u.fullName}
                        </span>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            u.role === 'manager'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {u.role}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        @{u.username}
                        {u.departmentNames.length > 0 && ` • ${u.departmentNames.join(', ')}`}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {isStarting ? (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    ) : (
                      <span className="text-[11px] font-semibold text-blue-600">Message</span>
                    )}
                  </div>
                </button>
              );
            })}

            {page < totalPages && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg disabled:opacity-50"
                >
                  {isLoading ? 'Loading...' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
