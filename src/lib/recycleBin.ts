import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import type { RecycleBinItemType } from '../types';

export interface LogRecycleBinInput {
  itemType: RecycleBinItemType;
  originalPath: string;
  parentId?: string;
  ownerUid: string;
  ownerName: string;
  ownerCode: string;
  title: string;
  preview: string;
  mediaType?: 'none' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  deletedByUid: string;
  deletedByName: string;
}

/**
 * Records a soft-deleted contact, direct message, or Nova message inside the
 * Admin Recycle Bin so Admin can inspect, restore, or permanently delete it.
 */
export async function logToRecycleBin(entry: LogRecycleBinInput): Promise<void> {
  const safeMediaType: 'none' | 'image' | 'video' | 'audio' =
    entry.mediaType === 'image' || entry.mediaType === 'video' || entry.mediaType === 'audio'
      ? entry.mediaType
      : 'none';
  try {
    await addDoc(collection(db, 'recycleBin'), {
      itemType: entry.itemType,
      originalPath: String(entry.originalPath || '').slice(0, 500),
      parentId: String(entry.parentId || '').slice(0, 260),
      ownerUid: String(entry.ownerUid || '').slice(0, 128),
      ownerName: String(entry.ownerName || 'User').slice(0, 80),
      ownerCode: String(entry.ownerCode || '').slice(0, 20),
      title: String(entry.title || 'Deleted item').slice(0, 120),
      preview: String(entry.preview || '').slice(0, 1000),
      mediaType: safeMediaType,
      mediaUrl: String(entry.mediaUrl || '').slice(0, 500),
      deletedByUid: String(entry.deletedByUid || '').slice(0, 128),
      deletedByName: String(entry.deletedByName || 'User').slice(0, 80),
      deletedAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking so user deletion still feels instant
    console.warn('Recycle bin log warning:', err);
  }
}
