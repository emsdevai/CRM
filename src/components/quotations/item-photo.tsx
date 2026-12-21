'use client'

// Photo buttons for a quotation line item: "Take photo" opens the camera on a phone,
// "From gallery" the files. Shared by the new-quotation builder and the edit screen.

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Camera, ImagePlus, Loader2, X } from 'lucide-react'
import { uploadQuotationItemImage } from '@/lib/actions/quotations'
import { compressImage } from '@/lib/utils/compress-image'
import { cn } from '@/lib/utils'

/** Shrinks a photo in the browser, then stores it; returns its public address. */
export async function uploadItemPhoto(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) {
    toast.error('Please choose a photo')
    return null
  }
  let ready = file
  try {
    ready = await compressImage(file, { maxSizeMB: 0.4, maxWidthOrHeight: 1600 })
  } catch {
    // Some phone formats cannot be shrunk in the browser; send the original if it is small enough.
  }
  const formData = new FormData()
  formData.append('file', ready)
  const { url, error } = await uploadQuotationItemImage(formData)
  if (error || !url) {
    toast.error(error ?? 'Photo upload failed')
    return null
  }
  return url
}

export function PhotoButtons({
  imageUrl,
  onChange,
  compact,
}: {
  imageUrl: string
  onChange: (url: string) => void
  compact?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    const url = await uploadItemPhoto(file)
    setBusy(false)
    if (url) onChange(url)
  }

  const buttonCls = cn(
    'inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-medium',
    'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50',
    compact ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm',
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
      <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      {busy ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading photo…
        </span>
      ) : (
        <>
          <button type="button" className={buttonCls} onClick={() => cameraRef.current?.click()}>
            <Camera className="w-3.5 h-3.5" /> {imageUrl ? 'Retake' : 'Take photo'}
          </button>
          <button type="button" className={buttonCls} onClick={() => galleryRef.current?.click()}>
            <ImagePlus className="w-3.5 h-3.5" /> {imageUrl ? 'Change' : 'From gallery'}
          </button>
          {imageUrl && (
            <button type="button" className={cn(buttonCls, 'text-red-600 dark:text-red-400')} onClick={() => onChange('')}>
              <X className="w-3.5 h-3.5" /> Remove
            </button>
          )}
        </>
      )}
    </div>
  )
}
