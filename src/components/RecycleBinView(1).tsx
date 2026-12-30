import React, { useMemo, useState } from 'react';
import {
  MessageSquare,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserX,
} from 'lucide-react';
import {
  arrayRemove,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatDateTime } from '../lib/constants';
import type { RecycleBinItem, RecycleBinItemType } from '../types';

interface Props {
  items: RecycleBinItem[];
  isGoogleLinked: boolean;
  onLinkGoogle?: () => Promise<void>;
  onNotifyToast: (msg: string) => void;
}

type FilterType = 'all' | RecycleBinItemType;

const TYPE_META: Record<RecycleBinItemType, { label: string; color: string; icon: React.ComponentType<{ className?: string }> }> = {
  contact: {
    label: 'Contact',
    color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
    icon: UserX,
  },
  direct_message: {
    label: 'Direct Msg',
    color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    icon: MessageSquare,
  },
  nova_message: {
    label: 'Nova Msg',
    color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
    icon: Sparkles,
  },
};

export const RecycleBinView: React.FC<Props> = ({
  items,
  isGoogleLinked,
  onLinkGoogle,
  onNotifyToast,
}) => {
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const counts = useMemo(() => {
    const c = { all: items.length, contact: 0, direct_message: 0, nova_message: 0 };
    for (const it of items) {
      if (it.itemType === 'contact') c.contact++;
      else if (it.itemType === 'direct_message') c.direct_message++;
      else if (it.itemType === 'nova_message') c.nova_message++;
    }
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.itemType !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q) ||
        item.ownerName.toLowerCase().includes(q) ||
        item.ownerCode.toLowerCase().includes(q) ||
        item.deletedByName.toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  const getDocRefFromPath = (rawPath: string) => {
    const parts = rawPath.split('/').filter(Boolean);
    if (parts.length < 2 || parts.length % 2 !== 0) return null;
    return doc(db, parts[0], ...parts.slice(1));
  };

  const handleRestore = async (item: RecycleBinItem) => {
    setBusyId(item.id);
    try {
      const targetRef = getDocRefFromPath(item.originalPath);
      if (targetRef) {
        if (item.itemType === 'contact') {
          await updateDoc(targetRef, {
            deletedBy: arrayRemove(item.deletedByUid),
            updatedAt: serverTimestamp(),
          });
        } else if (item.itemType === 'direct_message') {
          await updateDoc(targetRef, {
            deletedBy: arrayRemove(item.deletedByUid),
          });
        } else if (item.itemType === 'nova_message') {
          await updateDoc(targetRef, {
            deletedByUser: false,
          });
        }
      }
      await deleteDoc(doc(db, 'recycleBin', item.id));
      onNotifyToast(`Restored: ${item.title}`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusyId(null);
    }
  };

  const permanentlyDeleteItem = async (item: RecycleBinItem) => {
    if (item.itemType === 'contact' && item.parentId) {
      // Remove child messages inside the direct chat room first so no orphaned data stays behind
      try {
        const msgSnap = await getDocs(
          query(collection(db, `directChats/${item.parentId}/messages`), limit(200))
        );
        await Promise.all(
          msgSnap.docs.map((md) =>
            deleteDoc(doc(db, `directChats/${item.parentId}/messages`, md.id)).catch(() => {})
          )
        );
      } catch {
        // Continue deleting parent chat & bin entry
      }
    }
    const targetRef = getDocRefFromPath(item.originalPath);
    if (targetRef) {
      await deleteDoc(targetRef).catch(() => {});
    }
    await deleteDoc(doc(db, 'recycleBin', item.id));
  };

  const handlePermanentDelete = async (item: RecycleBinItem) => {
    setBusyId(item.id);
    try {
      await permanentlyDeleteItem(item);
      onNotifyToast('Permanently deleted.');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyBin = async () => {
    setBusyId('__all__');
    try {
      for (const item of filtered) {
        await permanentlyDeleteItem(item);
      }
      setConfirmEmpty(false);
      onNotifyToast(`Permanently deleted ${filtered.length} item(s).`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Could not empty Recycle Bin.');
    } finally {
      setBusyId(null);
    }
  };

  if (!isGoogleLinked) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
          <Trash2 className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            Admin Recycle Bin
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Link your Google admin account once to view deleted contacts and messages, restore them, or delete them permanently from Firestore.
          </p>
          {onLinkGoogle && (
            <button
              type="button"
              onClick={() => void onLinkGoogle()}
              className="mt-4 min-h-[42px] rounded-xl bg-indigo-700 px-5 text-xs font-medium text-white transition hover:bg-indigo-800"
            >
              Link Google Account
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
              <Trash2 className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              <span>Recycle Bin</span>
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Contacts, direct chats, and Nova messages deleted by users land here. Restore them anytime or delete them permanently.
            </p>
          </div>
          {filtered.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmEmpty ? (
                <>
                  <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                    Delete {filtered.length} permanently?
                  </span>
                  <button
                    type="button"
                    disabled={busyId === '__all__'}
                    onClick={() => void handleEmptyBin()}
                    className="min-h-[38px] rounded-xl bg-rose-600 px-3.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {busyId === '__all__' ? 'Deleting…' : 'Yes, Delete All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(false)}
                    className="min-h-[38px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Empty Bin ({filtered.length})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Filters & Search */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'contact', label: `Contacts (${counts.contact})` },
                { id: 'direct_message', label: `Direct Msgs (${counts.direct_message})` },
                { id: 'nova_message', label: `Nova Msgs (${counts.nova_message})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-[36px] rounded-xl px-3 text-xs font-medium transition ${
                  filter === f.id
                    ? 'bg-indigo-700 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search deleted items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-[38px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* List */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900/60">
            <Trash2 className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
              Recycle Bin is clean
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              When any user deletes a contact or message from the frontend, it will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((item) => {
              const meta = TYPE_META[item.itemType] || TYPE_META.nova_message;
              const Icon = meta.icon;
              const isBusy = busyId === item.id || busyId === '__all__';
              return (
                <article
                  key={item.id}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 gap-3">
                    {item.mediaType === 'image' && item.mediaUrl ? (
                      <img
                        src={item.mediaUrl}
                        alt={item.title}
                        className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <Icon className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.color}`}>
                          {meta.label}
                        </span>
                        <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {item.title}
                        </h3>
                        {item.ownerCode && (
                          <span className="font-code text-[10px] text-slate-500">
                            {item.ownerCode}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.preview || '(No text content)'}
                      </p>
                      <p className="mt-1.5 text-[10px] text-slate-400">
                        Deleted by <strong className="text-slate-600 dark:text-slate-300">{item.deletedByName}</strong> ·{' '}
                        {item.createdAt ? formatDateTime(item.createdAt) : new Date(item.deletedAtMs).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 sm:pl-3">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRestore(item)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePermanentDelete(item)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-medium text-white transition hover:bg-rose-700 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
