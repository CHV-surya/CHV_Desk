import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  MessageSquare,
  MessageSquarePlus,
  X,
  Send,
  Trash2,
  Users,
  User,
  Plus,
  Info,
  ChevronLeft,
  Loader2,
  AlertCircle,
  RefreshCw,
  ArrowDown,
  Check,
  Hash,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { chatApi, MAX_CHAT_MESSAGE_LENGTH } from '../../lib/chatApi';
import { ApiError } from '../../lib/api';
import { ChatRoom, ChatRoomType, ChatMessage } from '../../types/chat';
import { ChatNewDirectModal } from './ChatNewDirectModal';
import { ChatGroupModal } from './ChatGroupModal';
import { ChatGroupInfoDrawer } from './ChatGroupInfoDrawer';

const OPEN_POLL_INTERVAL_MS = 4000; // 4 seconds while open (within 3-5s spec)
const CLOSED_UNREAD_POLL_INTERVAL_MS = 20000; // 20 seconds while closed
const MESSAGES_PAGE_SIZE = 30;
const APP_TIMEZONE = 'Asia/Kolkata';

function formatMessageTimeIST(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getDateKeyIST(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function formatDateLabelIST(dateKey: string): string {
  const todayKey = getDateKeyIST(new Date().toISOString());
  const yesterdayDate = new Date(Date.now() - 86400000);
  const yesterdayKey = getDateKeyIST(yesterdayDate.toISOString());

  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterdayKey) return 'Yesterday';

  const d = new Date(`${dateKey}T12:00:00+05:30`);
  if (isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('en-IN', {
    timeZone: APP_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatRoomPreviewTime(iso: string): string {
  const msgDateKey = getDateKeyIST(iso);
  const todayKey = getDateKeyIST(new Date().toISOString());
  if (msgDateKey === todayKey) {
    return formatMessageTimeIST(iso);
  }
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    timeZone: APP_TIMEZONE,
    day: 'numeric',
    month: 'short',
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function sortRoomsList(list: ChatRoom[]): ChatRoom[] {
  return [...list].sort((a, b) => {
    if (a.lastMessage && b.lastMessage) {
      return (
        new Date(b.lastMessage.createdAt).getTime() -
        new Date(a.lastMessage.createdAt).getTime()
      );
    }
    if (a.lastMessage) return -1;
    if (b.lastMessage) return 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

function computeUnreadByType(list: ChatRoom[]): Record<ChatRoomType, number> {
  const totals: Record<ChatRoomType, number> = { department: 0, direct: 0, group: 0 };
  for (const room of list) {
    totals[room.roomType] = (totals[room.roomType] || 0) + (room.unreadCount || 0);
  }
  return totals;
}

function mergeMessagesChronologically(
  existing: ChatMessage[],
  incoming: ChatMessage[],
  deletedIds: string[] = []
): ChatMessage[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, ChatMessage>();

  for (const msg of existing) {
    if (!deletedSet.has(msg.id)) {
      byId.set(msg.id, msg);
    }
  }
  for (const msg of incoming) {
    if (!deletedSet.has(msg.id)) {
      byId.set(msg.id, msg);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const tDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (tDiff !== 0) return tDiff;
    return a.id.localeCompare(b.id);
  });
}

export const FloatingChatWidget: React.FC = () => {
  const { currentUser, activeDepartmentId } = useAuth();

  // Panel open / mobile navigation / tab / sub-overlay state
  const [isOpen, setIsOpen] = useState(false);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [activeTab, setActiveTab] = useState<ChatRoomType>('department');
  const [showNewDirectModal, setShowNewDirectModal] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [showGroupInfoDrawer, setShowGroupInfoDrawer] = useState(false);

  // Rooms & unread counts
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [totalUnread, setTotalUnread] = useState(0);
  const [unreadByType, setUnreadByType] = useState<Record<ChatRoomType, number>>({
    department: 0,
    direct: 0,
    group: 0,
  });
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);

  // Active room messages & pagination
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [hasUnseenBelow, setHasUnseenBelow] = useState(false);

  // Input & actions
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  // Refs for concurrency safety, outside-click, and scroll management
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isOpenRef = useRef<boolean>(false);
  const selectedRoomIdRef = useRef<string | null>(null);
  const roomsRef = useRef<ChatRoom[]>([]);
  const messagesRef = useRef<ChatMessage[]>([]);
  const lastSyncTimeRef = useRef<string | null>(null);
  const roomLoadSeqRef = useRef(0);
  const isPollingInFlightRef = useRef(false);
  const pollTickRef = useRef(0);
  const isSendingRef = useRef(false);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    selectedRoomIdRef.current = selectedRoomId;
  }, [selectedRoomId]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) || null,
    [rooms, selectedRoomId]
  );

  const filteredRooms = useMemo(
    () => rooms.filter((r) => r.roomType === activeTab),
    [rooms, activeTab]
  );

  // Reset all chat state when user changes or logs out
  useEffect(() => {
    setIsOpen(false);
    setMobileShowChat(false);
    setActiveTab('department');
    setShowNewDirectModal(false);
    setShowCreateGroupModal(false);
    setShowGroupInfoDrawer(false);
    setRooms([]);
    setSelectedRoomId(null);
    setMessages([]);
    setTotalUnread(0);
    setUnreadByType({ department: 0, direct: 0, group: 0 });
    setHasMoreOlder(false);
    setNextCursor(null);
    setDraft('');
    setRoomsError(null);
    setMessagesError(null);
    setSendError(null);
    setConfirmDeleteId(null);
    setAuthExpired(false);
    lastSyncTimeRef.current = null;
  }, [currentUser?.id]);

  const handleApiError = useCallback((err: unknown, fallback: string): string => {
    if (err instanceof ApiError) {
      if (err.statusCode === 401) {
        setAuthExpired(true);
        return 'Your session has expired. Please refresh and log in again.';
      }
      return err.message || fallback;
    }
    if (err instanceof Error) {
      return err.message || fallback;
    }
    return fallback;
  }, []);

  const isNearBottom = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    requestAnimationFrame(() => {
      const el = messagesContainerRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior });
        setHasUnseenBelow(false);
      }
    });
  }, []);

  // Fetch authorized rooms list (all 3 types in a single lightweight request)
  const fetchRooms = useCallback(
    async (autoSelectIfNone: boolean = true) => {
      if (!currentUser || authExpired) return;
      setIsLoadingRooms(true);
      setRoomsError(null);

      try {
        const roomList = await chatApi.getRooms('all');
        setRooms(roomList);
        const total = roomList.reduce((acc, r) => acc + r.unreadCount, 0);
        setTotalUnread(total);
        setUnreadByType(computeUnreadByType(roomList));

        if (autoSelectIfNone && roomList.length > 0) {
          const currentSelectedStillValid = roomList.some(
            (r) => r.id === selectedRoomIdRef.current
          );
          if (!currentSelectedStillValid) {
            const preferred =
              (activeDepartmentId &&
                roomList.find(
                  (r) => r.roomType === 'department' && r.departmentId === activeDepartmentId
                )) ||
              roomList.find((r) => r.roomType === 'department') ||
              roomList[0];
            selectedRoomIdRef.current = preferred.id;
            setSelectedRoomId(preferred.id);
            setActiveTab(preferred.roomType);
          }
        } else if (roomList.length === 0) {
          setSelectedRoomId(null);
          setMessages([]);
        }
      } catch (err) {
        setRoomsError(handleApiError(err, 'Failed to load chats.'));
      } finally {
        setIsLoadingRooms(false);
      }
    },
    [currentUser, authExpired, activeDepartmentId, handleApiError]
  );

  // Fetch unread counts (lightweight)
  const refreshUnreadCounts = useCallback(async () => {
    if (!currentUser || authExpired) return;
    try {
      const data = await chatApi.getUnreadCounts();
      const activeOpenRoomId = isOpenRef.current ? selectedRoomIdRef.current : null;
      const adjustedRooms: Record<string, number> = { ...data.rooms };
      const removedActiveCount =
        activeOpenRoomId && adjustedRooms[activeOpenRoomId] ? adjustedRooms[activeOpenRoomId] : 0;

      if (activeOpenRoomId && adjustedRooms[activeOpenRoomId]) {
        adjustedRooms[activeOpenRoomId] = 0;
      }

      const adjustedTotal = Object.values(adjustedRooms).reduce((acc, c) => acc + c, 0);
      setTotalUnread(adjustedTotal);

      const nextByType: Record<ChatRoomType, number> = {
        department: data.byType?.department ?? 0,
        direct: data.byType?.direct ?? 0,
        group: data.byType?.group ?? 0,
      };
      if (activeOpenRoomId && removedActiveCount > 0) {
        const activeRoomObj = roomsRef.current.find((r) => r.id === activeOpenRoomId);
        if (activeRoomObj) {
          nextByType[activeRoomObj.roomType] = Math.max(
            0,
            nextByType[activeRoomObj.roomType] - removedActiveCount
          );
        }
      }
      setUnreadByType(nextByType);

      const knownIds = new Set(roomsRef.current.map((r) => r.id));
      const hasUnknownRoomWithUnread = Object.entries(adjustedRooms).some(
        ([roomId, count]) => count > 0 && !knownIds.has(roomId)
      );

      setRooms((prev) =>
        prev.map((room) => ({
          ...room,
          unreadCount:
            room.id === activeOpenRoomId ? 0 : adjustedRooms[room.id] ?? room.unreadCount,
        }))
      );

      // If another user started a new private chat or added us to a group while open, refresh list
      if (isOpenRef.current && hasUnknownRoomWithUnread) {
        fetchRooms(false);
      }
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 401) {
        setAuthExpired(true);
      }
    }
  }, [currentUser, authExpired, fetchRooms]);

  // Mark room as read on backend & locally
  const markRoomRead = useCallback(
    async (roomId: string) => {
      if (!currentUser || authExpired) return;
      try {
        await chatApi.markRoomAsRead(roomId);
        setRooms((prev) => {
          const updated = prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r));
          const sum = updated.reduce((acc, r) => acc + r.unreadCount, 0);
          setTotalUnread(sum);
          setUnreadByType(computeUnreadByType(updated));
          return updated;
        });
      } catch {
        // Non-blocking
      }
    },
    [currentUser, authExpired]
  );

  // Load initial messages for a selected room
  const loadRoomMessages = useCallback(
    async (roomId: string) => {
      if (!currentUser || authExpired) return;
      const seq = ++roomLoadSeqRef.current;

      setIsLoadingMessages(true);
      setMessagesError(null);
      setSendError(null);
      setConfirmDeleteId(null);
      setHasUnseenBelow(false);

      try {
        const res = await chatApi.getMessages(roomId, { limit: MESSAGES_PAGE_SIZE });
        if (seq !== roomLoadSeqRef.current || selectedRoomIdRef.current !== roomId) {
          return;
        }

        setMessages(res.messages);
        setHasMoreOlder(res.hasMore);
        setNextCursor(res.nextCursor);
        lastSyncTimeRef.current = res.serverTime;

        scrollToBottom('auto');
        await markRoomRead(roomId);
      } catch (err) {
        if (seq !== roomLoadSeqRef.current) return;
        setMessagesError(handleApiError(err, 'Failed to load messages.'));
      } finally {
        if (seq === roomLoadSeqRef.current) {
          setIsLoadingMessages(false);
        }
      }
    },
    [currentUser, authExpired, scrollToBottom, markRoomRead, handleApiError]
  );

  // Initial unread count load when authenticated
  useEffect(() => {
    if (!currentUser) return;
    refreshUnreadCounts();
  }, [currentUser, refreshUnreadCounts]);

  // Fetch rooms whenever panel opens
  useEffect(() => {
    if (isOpen && currentUser && !authExpired) {
      fetchRooms(true);
    }
  }, [isOpen, currentUser, authExpired, fetchRooms]);

  // Load messages whenever selectedRoomId changes while open
  useEffect(() => {
    if (isOpen && selectedRoomId && currentUser && !authExpired) {
      loadRoomMessages(selectedRoomId);
    }
  }, [isOpen, selectedRoomId, currentUser, authExpired, loadRoomMessages]);

  // Polling:
  // - Panel OPEN: incremental message poll every 4s + periodic unread refresh every ~8s
  // - Panel CLOSED: unread counts poll every 20s
  useEffect(() => {
    if (!currentUser || authExpired) return;

    if (!isOpen) {
      const closedTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          refreshUnreadCounts();
        }
      }, CLOSED_UNREAD_POLL_INTERVAL_MS);

      return () => window.clearInterval(closedTimer);
    }

    pollTickRef.current = 0;

    const openTimer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      if (isPollingInFlightRef.current) return;

      const roomId = selectedRoomIdRef.current;
      isPollingInFlightRef.current = true;
      pollTickRef.current += 1;

      try {
        if (roomId && lastSyncTimeRef.current) {
          const currentMsgs = messagesRef.current;
          const latestMsg = currentMsgs[currentMsgs.length - 1];

          // Use latest message timestamp/id if available; otherwise use lastSyncTime minus 1s safety buffer
          const afterTimestamp = latestMsg
            ? latestMsg.createdAt
            : new Date(new Date(lastSyncTimeRef.current).getTime() - 1000).toISOString();

          const res = await chatApi.getMessages(roomId, {
            after: afterTimestamp,
            afterId: latestMsg?.id,
            syncSince: lastSyncTimeRef.current,
            limit: 50,
          });

          // Guard against room switch while request was in flight
          if (selectedRoomIdRef.current === roomId) {
            lastSyncTimeRef.current = res.serverTime;

            if (res.messages.length > 0 || res.deletedMessageIds.length > 0) {
              const wasAtBottom = isNearBottom();
              const nextMerged = mergeMessagesChronologically(
                messagesRef.current,
                res.messages,
                res.deletedMessageIds
              );

              setMessages(nextMerged);

              if (res.messages.length > 0 || res.deletedMessageIds.length > 0) {
                const newest = nextMerged[nextMerged.length - 1] || null;
                setRooms((prev) =>
                  prev.map((r) =>
                    r.id === roomId
                      ? {
                          ...r,
                          unreadCount: 0,
                          lastMessage: newest
                            ? {
                                id: newest.id,
                                message: newest.message,
                                senderName: newest.senderName,
                                createdAt: newest.createdAt,
                              }
                            : null,
                        }
                      : r
                  )
                );
              }

              if (res.messages.length > 0) {
                // If incoming messages include other users, update read cursor
                const hasIncomingFromOthers = res.messages.some(
                  (m) => m.senderId !== currentUser.id
                );
                if (hasIncomingFromOthers) {
                  await markRoomRead(roomId);
                }

                if (wasAtBottom) {
                  scrollToBottom('smooth');
                } else {
                  setHasUnseenBelow(true);
                }
              }
            }
          }
        }

        // Every 2nd tick (~8s), refresh unread badges for other departments
        if (pollTickRef.current % 2 === 0) {
          await refreshUnreadCounts();
        }
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 401) {
          setAuthExpired(true);
        }
      } finally {
        isPollingInFlightRef.current = false;
      }
    }, OPEN_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(openTimer);
      isPollingInFlightRef.current = false;
    };
  }, [
    isOpen,
    currentUser,
    authExpired,
    isNearBottom,
    scrollToBottom,
    markRoomRead,
    refreshUnreadCounts,
  ]);

  // Close panel when clicking outside or pressing Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        fabRef.current &&
        !fabRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
        } else if (showNewDirectModal) {
          setShowNewDirectModal(false);
        } else if (showCreateGroupModal) {
          setShowCreateGroupModal(false);
        } else if (showGroupInfoDrawer) {
          setShowGroupInfoDrawer(false);
        } else {
          setIsOpen(false);
        }
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, confirmDeleteId, showNewDirectModal, showCreateGroupModal, showGroupInfoDrawer]);

  // Load older messages (upward pagination) while preserving scroll offset
  const handleLoadOlder = useCallback(async () => {
    const roomId = selectedRoomIdRef.current;
    if (!roomId || !hasMoreOlder || !nextCursor || isLoadingOlder || authExpired) return;

    const container = messagesContainerRef.current;
    const prevScrollHeight = container?.scrollHeight || 0;
    const prevScrollTop = container?.scrollTop || 0;

    setIsLoadingOlder(true);
    try {
      const res = await chatApi.getMessages(roomId, {
        limit: MESSAGES_PAGE_SIZE,
        before: nextCursor,
      });

      if (selectedRoomIdRef.current !== roomId) return;

      setMessages((prev) => mergeMessagesChronologically(prev, res.messages));
      setHasMoreOlder(res.hasMore);
      setNextCursor(res.nextCursor);

      requestAnimationFrame(() => {
        if (container) {
          const newScrollHeight = container.scrollHeight;
          container.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
        }
      });
    } catch (err) {
      setMessagesError(handleApiError(err, 'Failed to load older messages.'));
    } finally {
      setIsLoadingOlder(false);
    }
  }, [hasMoreOlder, nextCursor, isLoadingOlder, authExpired, handleApiError]);

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    if (el.scrollTop < 40 && hasMoreOlder && !isLoadingOlder && !isLoadingMessages) {
      handleLoadOlder();
    }
    if (isNearBottom() && hasUnseenBelow) {
      setHasUnseenBelow(false);
    }
  };

  // Send a new message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedRoomId || isSendingRef.current || authExpired) return;

    const trimmed = draft.trim();
    if (!trimmed) {
      setSendError('Please enter a message before sending.');
      return;
    }
    if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
      setSendError(`Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters.`);
      return;
    }

    isSendingRef.current = true;
    setIsSending(true);
    setSendError(null);

    try {
      const created = await chatApi.sendMessage(selectedRoomId, trimmed);
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }

      // Immediately merge into UI (deduplicated by ID against concurrent polling)
      setMessages((prev) => mergeMessagesChronologically(prev, [created]));
      setRooms((prev) => {
        const updated = prev.map((r) =>
          r.id === selectedRoomId
            ? {
                ...r,
                unreadCount: 0,
                lastMessage: {
                  id: created.id,
                  message: created.message,
                  senderName: created.senderName,
                  createdAt: created.createdAt,
                },
              }
            : r
        );
        return sortRoomsList(updated);
      });

      scrollToBottom('smooth');
    } catch (err) {
      setSendError(handleApiError(err, 'Failed to send message. Please try again.'));
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
      textareaRef.current?.focus();
    }
  };

  // Delete an authorized message
  const handleDeleteMessage = async (messageId: string) => {
    if (deletingMessageId || authExpired) return;
    setDeletingMessageId(messageId);
    setSendError(null);

    try {
      await chatApi.deleteMessage(messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      setConfirmDeleteId(null);

      // Update room preview if deleted message was the latest preview
      setRooms((prev) =>
        prev.map((r) => {
          if (r.id === selectedRoomId && r.lastMessage?.id === messageId) {
            const remaining = messagesRef.current.filter((m) => m.id !== messageId);
            const nextLast = remaining[remaining.length - 1] || null;
            return {
              ...r,
              lastMessage: nextLast
                ? {
                    id: nextLast.id,
                    message: nextLast.message,
                    senderName: nextLast.senderName,
                    createdAt: nextLast.createdAt,
                  }
                : null,
            };
          }
          return r;
        })
      );
    } catch (err) {
      setSendError(handleApiError(err, 'Failed to delete message.'));
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleSelectRoom = (roomId: string) => {
    selectedRoomIdRef.current = roomId;
    setSelectedRoomId(roomId);
    setMobileShowChat(true);
    setShowGroupInfoDrawer(false);
    setSendError(null);
    setConfirmDeleteId(null);
  };

  const handleUpsertAndSelectRoom = useCallback((room: ChatRoom) => {
    setRooms((prev) => {
      const exists = prev.some((r) => r.id === room.id);
      const next = exists
        ? prev.map((r) => (r.id === room.id ? room : r))
        : [room, ...prev];
      const sorted = sortRoomsList(next);
      setTotalUnread(sorted.reduce((acc, r) => acc + r.unreadCount, 0));
      setUnreadByType(computeUnreadByType(sorted));
      return sorted;
    });
    setActiveTab(room.roomType);
    selectedRoomIdRef.current = room.id;
    setSelectedRoomId(room.id);
    setMobileShowChat(true);
    setShowGroupInfoDrawer(false);
    setSendError(null);
    setConfirmDeleteId(null);
  }, []);

  const handleGroupRoomUpdated = useCallback((updated: ChatRoom) => {
    setRooms((prev) =>
      prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r))
    );
  }, []);

  const handleDraftChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
    if (sendError) setSendError(null);
    // Auto-resize textarea cleanly up to 96px
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };

  const handleDraftKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Group messages by IST calendar day for date separators
  const groupedMessages = useMemo(() => {
    const groups: Array<{ dateKey: string; label: string; items: ChatMessage[] }> = [];
    for (const msg of messages) {
      const key = getDateKeyIST(msg.createdAt);
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.dateKey !== key) {
        groups.push({ dateKey: key, label: formatDateLabelIST(key), items: [msg] });
      } else {
        lastGroup.items.push(msg);
      }
    }
    return groups;
  }, [messages]);

  if (!currentUser) {
    return null;
  }

  return (
    <div className="no-print">
      {/* Floating Chat Panel */}
      {isOpen && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="WorkTrack Chat"
          className="fixed bottom-20 right-4 sm:right-5 z-50 w-[calc(100vw-2rem)] sm:w-[700px] lg:w-[780px] h-[min(600px,calc(100vh-7rem))] bg-white rounded-2xl shadow-modal border border-slate-200/90 flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          {/* Panel Header (WorkTrack Deep Navy) */}
          <div className="flex items-center justify-between px-4 py-3 bg-[#142653] text-white border-b border-[#1e3a7a]/80 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              {mobileShowChat && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowChat(false);
                    setShowGroupInfoDrawer(false);
                  }}
                  className="sm:hidden p-1.5 -ml-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                  aria-label="Back to chat list"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <div className="w-8 h-8 rounded-xl bg-blue-500/25 border border-blue-400/30 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-blue-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold tracking-tight text-white truncate">
                    WorkTrack Chat
                  </h2>
                  {totalUnread > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500 text-white leading-none">
                      {totalUnread > 99 ? '99+' : totalUnread}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300 truncate">
                  {selectedRoom
                    ? `${selectedRoom.displayName} • ${
                        selectedRoom.roomType === 'department'
                          ? 'Department'
                          : selectedRoom.roomType === 'direct'
                          ? 'Private'
                          : 'Group'
                      }`
                    : 'Departments, Private & Groups'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  fetchRooms(false);
                  if (selectedRoomId) {
                    loadRoomMessages(selectedRoomId);
                  }
                }}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                title="Refresh chat"
                aria-label="Refresh chat"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingRooms ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                title="Close chat"
                aria-label="Close chat panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Expired Auth Notice */}
          {authExpired && (
            <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Your session has expired. Please refresh the page and log in again.</span>
            </div>
          )}

          {/* Body: Two-Pane Desktop / Single-Pane Mobile */}
          <div className="flex-1 flex min-h-0 overflow-hidden bg-[#F4F7FC] relative">
            {/* Left Pane: Tabbed Conversations List */}
            <aside
              className={`${
                mobileShowChat ? 'hidden sm:flex' : 'flex'
              } w-full sm:w-64 lg:w-72 flex-col bg-white border-r border-slate-200/80 shrink-0 min-h-0`}
            >
              {/* Conversation Type Tabs */}
              <div
                role="tablist"
                aria-label="Chat types"
                className="grid grid-cols-3 p-1.5 gap-1 bg-slate-50 border-b border-slate-200/80 shrink-0"
              >
                {(
                  [
                    { id: 'department' as ChatRoomType, label: 'Depts', icon: Hash },
                    { id: 'direct' as ChatRoomType, label: 'Private', icon: User },
                    { id: 'group' as ChatRoomType, label: 'Groups', icon: Users },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const tabUnread = unreadByType[tab.id] || 0;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setShowGroupInfoDrawer(false);
                      }}
                      className={`relative flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                        isActive
                          ? 'bg-white text-[#142653] shadow-sm border border-slate-200/90'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100/80'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{tab.label}</span>
                      {tabUnread > 0 && (
                        <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                          {tabUnread > 9 ? '9+' : tabUnread}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab Sub-Toolbar */}
              <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {activeTab === 'department'
                    ? `Departments (${filteredRooms.length})`
                    : activeTab === 'direct'
                    ? `Private (${filteredRooms.length})`
                    : `Groups (${filteredRooms.length})`}
                </span>

                {activeTab === 'department' && currentUser.role === 'admin' && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
                    All Access
                  </span>
                )}

                {activeTab === 'direct' && (
                  <button
                    type="button"
                    onClick={() => setShowNewDirectModal(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-sm transition-colors shrink-0"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    New
                  </button>
                )}

                {activeTab === 'group' && currentUser.role !== 'employee' && (
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupModal(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-sm transition-colors shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    Create
                  </button>
                )}
              </div>

              {/* Conversation List */}
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {isLoadingRooms && rooms.length === 0 ? (
                  <div className="space-y-2 p-2">
                    {[1, 2, 3].map((n) => (
                      <div
                        key={n}
                        className="h-14 rounded-xl bg-slate-100 animate-pulse"
                      />
                    ))}
                  </div>
                ) : roomsError ? (
                  <div className="p-3 text-center space-y-2">
                    <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
                    <p className="text-xs text-rose-700 font-medium">{roomsError}</p>
                    <button
                      type="button"
                      onClick={() => fetchRooms(true)}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Try again
                    </button>
                  </div>
                ) : filteredRooms.length === 0 ? (
                  <div className="p-5 text-center space-y-2.5">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                      {activeTab === 'department' ? (
                        <Hash className="w-5 h-5" />
                      ) : activeTab === 'direct' ? (
                        <User className="w-5 h-5" />
                      ) : (
                        <Users className="w-5 h-5" />
                      )}
                    </div>
                    {activeTab === 'department' ? (
                      <>
                        <p className="text-xs font-bold text-slate-700">No Department Chats</p>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          You are not assigned to any active department yet. Contact an administrator.
                        </p>
                      </>
                    ) : activeTab === 'direct' ? (
                      <>
                        <p className="text-xs font-bold text-slate-700">No Private Chats</p>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          Start a private one-to-one conversation with an authorized colleague.
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowNewDirectModal(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" />
                          Start Private Chat
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="text-xs font-bold text-slate-700">No Group Chats</p>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          {currentUser.role === 'employee'
                            ? 'Groups created by your department manager will appear here.'
                            : 'Create a focused group chat for members of your assigned departments.'}
                        </p>
                        {currentUser.role !== 'employee' && (
                          <button
                            type="button"
                            onClick={() => setShowCreateGroupModal(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Create Group
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  filteredRooms.map((room) => {
                    const isSelected = room.id === selectedRoomId;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => handleSelectRoom(room.id)}
                        className={`w-full text-left p-2.5 rounded-xl transition-all border ${
                          isSelected
                            ? 'bg-blue-50/90 border-blue-200 shadow-sm'
                            : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {room.roomType === 'department' ? (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white shadow-sm"
                                style={{ backgroundColor: room.departmentColor || '#2563EB' }}
                              />
                            ) : room.roomType === 'direct' ? (
                              <span className="w-6 h-6 rounded-full bg-[#142653] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {getInitials(room.displayName)}
                              </span>
                            ) : (
                              <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                                <Users className="w-3.5 h-3.5" />
                              </span>
                            )}
                            <span
                              className={`text-xs font-bold truncate ${
                                isSelected ? 'text-blue-900' : 'text-slate-800'
                              }`}
                            >
                              {room.displayName}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {room.lastMessage && (
                              <span className="text-[10px] text-slate-400 font-medium">
                                {formatRoomPreviewTime(room.lastMessage.createdAt)}
                              </span>
                            )}
                            {room.unreadCount > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
                                {room.unreadCount > 99 ? '99+' : room.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          className={`flex items-center justify-between gap-2 mt-1 ${
                            room.roomType === 'department' ? 'pl-4' : 'pl-8'
                          }`}
                        >
                          <p className="text-[11px] text-slate-500 truncate">
                            {room.lastMessage ? (
                              <>
                                <span className="font-semibold text-slate-600">
                                  {room.lastMessage.senderName.split(' ')[0]}:
                                </span>{' '}
                                {room.lastMessage.message}
                              </>
                            ) : (
                              <span className="italic text-slate-400">
                                {room.roomType === 'group'
                                  ? `${room.memberCount} member${room.memberCount === 1 ? '' : 's'}`
                                  : 'No messages yet'}
                              </span>
                            )}
                          </p>
                          {room.roomType === 'group' && room.lastMessage && (
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {room.memberCount}m
                            </span>
                          )}
                          {room.roomType === 'direct' && room.peerUser && room.peerUser.role !== 'employee' && (
                            <span
                              className={`text-[9px] font-bold uppercase px-1 py-0.5 rounded shrink-0 ${
                                room.peerUser.role === 'admin'
                                  ? 'bg-purple-100 text-purple-700'
                                  : 'bg-blue-100 text-blue-700'
                              }`}
                            >
                              {room.peerUser.role}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Pane: Selected Conversation */}
            <section
              className={`${
                mobileShowChat ? 'flex' : 'hidden sm:flex'
              } flex-1 flex-col min-w-0 min-h-0 bg-[#F4F7FC]`}
            >
              {!selectedRoom ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center mb-3">
                    <MessageSquare className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Select a Conversation
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs">
                    Choose a department channel, private conversation, or group chat from the sidebar.
                  </p>
                </div>
              ) : (
                <>
                  {/* Prominent Conversation Sub-Header */}
                  <div className="px-4 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {selectedRoom.roomType === 'department' ? (
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-sm"
                          style={{ backgroundColor: selectedRoom.departmentColor || '#2563EB' }}
                        >
                          {selectedRoom.displayName.slice(0, 2).toUpperCase()}
                        </div>
                      ) : selectedRoom.roomType === 'direct' ? (
                        <div className="w-8 h-8 rounded-full bg-[#142653] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-sm">
                          {getInitials(selectedRoom.displayName)}
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                          <Users className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate leading-tight">
                            {selectedRoom.displayName}
                          </h3>
                          {selectedRoom.roomType === 'direct' &&
                            selectedRoom.peerUser &&
                            selectedRoom.peerUser.role !== 'employee' && (
                              <span
                                className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                  selectedRoom.peerUser.role === 'admin'
                                    ? 'bg-purple-100 text-purple-700'
                                    : 'bg-blue-100 text-blue-700'
                                }`}
                              >
                                {selectedRoom.peerUser.role}
                              </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium mt-0.5 truncate">
                          {selectedRoom.roomType === 'direct' ? (
                            <span className="truncate">
                              {selectedRoom.peerUser
                                ? `@${selectedRoom.peerUser.username} • Private chat`
                                : 'Private chat'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <Users className="w-3 h-3 text-slate-400" />
                              {selectedRoom.memberCount} member
                              {selectedRoom.memberCount === 1 ? '' : 's'}
                            </span>
                          )}
                          <span>•</span>
                          <span className="inline-flex items-center gap-1 text-emerald-600 shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Live sync
                          </span>
                        </div>
                      </div>
                    </div>

                    {selectedRoom.roomType === 'group' && (
                      <button
                        type="button"
                        onClick={() => setShowGroupInfoDrawer(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors shrink-0"
                        title="Group details & members"
                      >
                        <Info className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{selectedRoom.isGroupOwner ? 'Manage' : 'Members'}</span>
                      </button>
                    )}
                  </div>

                  {/* Message History Area */}
                  <div
                    ref={messagesContainerRef}
                    onScroll={handleMessagesScroll}
                    className="flex-1 overflow-y-auto px-4 py-3 space-y-3 relative"
                  >
                    {/* Load Older Messages Trigger */}
                    {hasMoreOlder && !isLoadingMessages && (
                      <div className="flex justify-center pb-1">
                        <button
                          type="button"
                          onClick={handleLoadOlder}
                          disabled={isLoadingOlder}
                          className="px-3 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-blue-600 hover:border-blue-300 shadow-sm transition-colors inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          {isLoadingOlder && <Loader2 className="w-3 h-3 animate-spin" />}
                          {isLoadingOlder ? 'Loading older messages...' : 'Load older messages'}
                        </button>
                      </div>
                    )}

                    {isLoadingMessages ? (
                      <div className="flex-1 h-full flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
                        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                        <span className="text-xs font-medium text-slate-500">
                          Loading {selectedRoom.displayName} messages...
                        </span>
                      </div>
                    ) : messagesError ? (
                      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
                        <AlertCircle className="w-5 h-5 text-rose-600 mx-auto" />
                        <p className="text-xs font-semibold text-rose-800">{messagesError}</p>
                        <button
                          type="button"
                          onClick={() => loadRoomMessages(selectedRoom.id)}
                          className="text-xs font-bold text-blue-600 hover:underline"
                        >
                          Retry
                        </button>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="py-12 text-center space-y-2">
                        <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200/80 text-blue-500 flex items-center justify-center mx-auto shadow-sm">
                          <MessageSquare className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-bold text-slate-700">
                          No messages in {selectedRoom.displayName} yet
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {selectedRoom.roomType === 'direct'
                            ? `Say hello to start your private conversation with ${selectedRoom.displayName}.`
                            : 'Send the first message to start collaborating with the team.'}
                        </p>
                      </div>
                    ) : (
                      groupedMessages.map((group) => (
                        <div key={group.dateKey} className="space-y-2.5">
                          {/* Date Separator */}
                          <div className="flex items-center justify-center my-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-bold tracking-wide">
                              {group.label}
                            </span>
                          </div>

                          {group.items.map((msg) => {
                            const isMine = msg.senderId === currentUser.id;
                            const isConfirming = confirmDeleteId === msg.id;
                            const isDeleting = deletingMessageId === msg.id;

                            return (
                              <div
                                key={msg.id}
                                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group`}
                              >
                                {/* Sender Name & Role */}
                                <div
                                  className={`flex items-center gap-1.5 mb-1 px-1 ${
                                    isMine ? 'flex-row-reverse' : 'flex-row'
                                  }`}
                                >
                                  <span className="text-[11px] font-bold text-slate-700">
                                    {isMine ? 'You' : msg.senderName}
                                  </span>
                                  {msg.senderRole === 'admin' && (
                                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 leading-none">
                                      Admin
                                    </span>
                                  )}
                                  {msg.senderRole === 'manager' && (
                                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 leading-none">
                                      Manager
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {formatMessageTimeIST(msg.createdAt)}
                                  </span>
                                </div>

                                {/* Bubble + Delete Action */}
                                <div
                                  className={`flex items-end gap-1.5 max-w-[85%] ${
                                    isMine ? 'flex-row-reverse' : 'flex-row'
                                  }`}
                                >
                                  <div
                                    className={`px-3.5 py-2 rounded-2xl text-[13px] leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                                      isMine
                                        ? 'bg-blue-600 text-white rounded-br-md'
                                        : 'bg-white text-slate-800 border border-slate-200/90 rounded-bl-md'
                                    }`}
                                  >
                                    {msg.message}
                                  </div>

                                  {msg.canDelete && !isConfirming && (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(msg.id)}
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all shrink-0"
                                      title="Delete message"
                                      aria-label="Delete message"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>

                                {/* Inline Delete Confirmation */}
                                {isConfirming && (
                                  <div className="mt-1.5 flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg text-[11px]">
                                    <span className="font-semibold text-rose-800">
                                      Delete message?
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => handleDeleteMessage(msg.id)}
                                      className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold hover:bg-rose-700 disabled:opacity-60 inline-flex items-center gap-1"
                                    >
                                      {isDeleting ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Check className="w-3 h-3" />
                                      )}
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))
                    )}
                  </div>

                  {/* Jump-to-latest pill when scrolled up and new messages arrive */}
                  {hasUnseenBelow && (
                    <div className="flex justify-center -mt-9 mb-2 z-10 pointer-events-none">
                      <button
                        type="button"
                        onClick={() => scrollToBottom('smooth')}
                        className="pointer-events-auto px-3 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold shadow-md hover:bg-blue-700 transition-colors inline-flex items-center gap-1"
                      >
                        <ArrowDown className="w-3 h-3" />
                        New messages
                      </button>
                    </div>
                  )}

                  {/* Message Input Footer */}
                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 bg-white border-t border-slate-200/80 shrink-0"
                  >
                    {sendError && (
                      <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {sendError}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSendError(null)}
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <div className="flex-1 relative">
                        <textarea
                          ref={textareaRef}
                          rows={1}
                          value={draft}
                          onChange={handleDraftChange}
                          onKeyDown={handleDraftKeyDown}
                          maxLength={MAX_CHAT_MESSAGE_LENGTH}
                          disabled={isSending || authExpired}
                          placeholder={
                            selectedRoom.roomType === 'department'
                              ? `Message #${selectedRoom.displayName}...`
                              : `Message ${selectedRoom.displayName}...`
                          }
                          className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 resize-none leading-snug placeholder:text-slate-400 disabled:opacity-60"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSending || !draft.trim() || authExpired}
                        className="h-10 w-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-sm transition-all disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                        title="Send message"
                        aria-label="Send message"
                      >
                        {isSending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between mt-1 px-0.5">
                      <span className="text-[10px] text-slate-400">
                        Enter to send • Shift+Enter for new line
                      </span>
                      {draft.length > 1500 && (
                        <span
                          className={`text-[10px] font-semibold ${
                            draft.length >= MAX_CHAT_MESSAGE_LENGTH
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {draft.length} / {MAX_CHAT_MESSAGE_LENGTH}
                        </span>
                      )}
                    </div>
                  </form>
                </>
              )}
            </section>

            {/* Sub-Overlays inside the chat panel */}
            {showNewDirectModal && (
              <ChatNewDirectModal
                onClose={() => setShowNewDirectModal(false)}
                onSelectRoom={handleUpsertAndSelectRoom}
              />
            )}

            {showCreateGroupModal && currentUser.role !== 'employee' && (
              <ChatGroupModal
                onClose={() => setShowCreateGroupModal(false)}
                onGroupCreated={handleUpsertAndSelectRoom}
              />
            )}

            {showGroupInfoDrawer && selectedRoom?.roomType === 'group' && (
              <ChatGroupInfoDrawer
                room={selectedRoom}
                onClose={() => setShowGroupInfoDrawer(false)}
                onRoomUpdated={handleGroupRoomUpdated}
              />
            )}
          </div>
        </div>
      )}

      {/* Fixed Bottom-Right Floating Chat Button */}
      <button
        ref={fabRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Close chat' : 'Open chat'}
        aria-expanded={isOpen}
        className={`fixed bottom-5 right-5 z-40 w-14 h-14 rounded-full shadow-lg flex items-center justify-center transition-all duration-200 focus:outline-none focus:ring-4 focus:ring-blue-500/30 ${
          isOpen
            ? 'bg-slate-800 hover:bg-slate-900 text-white scale-95'
            : 'bg-[#142653] hover:bg-blue-700 text-white hover:scale-105'
        }`}
      >
        {isOpen ? (
          <X className="w-6 h-6" />
        ) : (
          <MessageSquare className="w-6 h-6" />
        )}

        {/* Unread Badge */}
        {!isOpen && totalUnread > 0 && (
          <span
            aria-label={`${totalUnread} unread messages`}
            className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-extrabold flex items-center justify-center ring-2 ring-white shadow-sm"
          >
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
      </button>
    </div>
  );
};
