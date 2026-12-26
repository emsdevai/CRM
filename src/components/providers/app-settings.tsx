'use client'

// What the signed-in person may open, and the admin's drop-down lists, for every
// screen inside the dashboard. Read once by the layout on the server.

import { createContext, useContext, type ReactNode } from 'react'
import { accessFor, canOpen, type Access, type TabKey } from '@/lib/access'
import { DEFAULT_LISTS, type Lists } from '@/lib/lists'

interface AppSettings {
  access: Access
  lists: Lists
}

const AppSettingsContext = createContext<AppSettings>({
  access: accessFor({ role: 'salesperson' }, null),
  lists: DEFAULT_LISTS,
})

export function AppSettingsProvider({ access, lists, children }: AppSettings & { children: ReactNode }) {
  return <AppSettingsContext.Provider value={{ access, lists }}>{children}</AppSettingsContext.Provider>
}

export const useLists = (): Lists => useContext(AppSettingsContext).lists
export const useAccess = (): Access => useContext(AppSettingsContext).access

/** This only hides things; the server and the database check again. */
export const useCanOpen = (tab: TabKey): boolean => canOpen(useAccess(), tab)
