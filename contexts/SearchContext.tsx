'use client';

import { createContext, useContext, useState, ReactNode, useCallback } from 'react';

interface SearchContextType {
  searchCount: number;
  handleSearchAttempt: () => boolean;
}

const SearchContext = createContext<SearchContextType | undefined>(undefined);

export const SearchProvider = ({ children }: { children: ReactNode }) => {
  const [searchCount, setSearchCount] = useState(0);

  // Login is optional: guests can search freely with no limit or forced redirect.
  const handleSearchAttempt = useCallback(() => {
    setSearchCount((count) => count + 1);
    return true;
  }, []);

  return (
    <SearchContext.Provider value={{ searchCount, handleSearchAttempt }}>
      {children}
    </SearchContext.Provider>
  );
};

export const useSearch = () => {
  const context = useContext(SearchContext);
  if (context === undefined) {
    throw new Error('useSearch must be used within a SearchProvider');
  }
  return context;
};
