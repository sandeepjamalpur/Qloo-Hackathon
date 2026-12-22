'use client';

import { createContext, useContext, useState, ReactNode, useCallback, useEffect } from 'react';
import type { CulturalItem } from '@/types';
import { useToast } from '@/hooks/use-toast';

const LIKED_STORAGE_KEY = 'kalaLikedItems';

interface LikedItemsContextType {
  likedItems: CulturalItem[];
  addLikedItem: (item: CulturalItem) => void;
  removeLikedItem: (itemId: string) => void;
  isLiked: (itemId: string) => boolean;
}

const LikedItemsContext = createContext<LikedItemsContextType | undefined>(undefined);

export const LikedItemsProvider = ({ children }: { children: ReactNode }) => {
  const [likedItems, setLikedItems] = useState<CulturalItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const { toast } = useToast();

  // Load persisted likes from localStorage on client mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LIKED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setLikedItems(parsed);
        }
      }
    } catch {
      console.warn('Could not read liked items from localStorage.');
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist likes to localStorage whenever they change (after initial hydration)
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(likedItems));
    } catch {
      console.warn('Could not save liked items to localStorage.');
    }
  }, [likedItems, hydrated]);

  const addLikedItem = useCallback(
    (item: CulturalItem) => {
      setLikedItems((prevItems) => {
        if (prevItems.some((i) => i.id === item.id)) {
          return prevItems;
        }
        return [...prevItems, item];
      });
      toast({ title: `Added "${item.name}" to your liked list.` });
    },
    [toast]
  );

  const removeLikedItem = useCallback(
    (itemId: string) => {
      const itemToRemove = likedItems.find((i) => i.id === itemId);
      setLikedItems((prevItems) => prevItems.filter((item) => item.id !== itemId));
      if (itemToRemove) {
        toast({ title: `Removed "${itemToRemove.name}" from your liked list.` });
      }
    },
    [likedItems, toast]
  );

  const isLiked = useCallback(
    (itemId: string) => likedItems.some((item) => item.id === itemId),
    [likedItems]
  );

  return (
    <LikedItemsContext.Provider value={{ likedItems, addLikedItem, removeLikedItem, isLiked }}>
      {children}
    </LikedItemsContext.Provider>
  );
};

export const useLikedItems = () => {
  const context = useContext(LikedItemsContext);
  if (context === undefined) {
    throw new Error('useLikedItems must be used within a LikedItemsProvider');
  }
  return context;
};
