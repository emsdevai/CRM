import { Lock } from 'lucide-react'

export default function NoAccessPage() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <Lock className="mb-3 h-8 w-8 text-zinc-400" />
      <h1 className="text-lg font-semibold text-zinc-900">No pages are turned on for you yet</h1>
      <p className="mt-1 text-sm text-zinc-500">Ask an admin to choose what your role can see.</p>
    </div>
  )
}
