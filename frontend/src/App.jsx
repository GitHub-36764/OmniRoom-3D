import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Box,
  Database,
  Globe,
  Layers,
  Loader2,
  Ruler,
  Trash2,
  Upload,
  AlertCircle,
} from 'lucide-react'
import RoomScene from './components/RoomScene'

const DEFAULT_API_URL = (import.meta.env.VITE_API_URL || '').trim()

function formatVec3(arr) {
  if (!Array.isArray(arr) || arr.length < 3) return '—'
  return `[${arr.slice(0, 3).map((v) => Number(v).toFixed(2)).join(', ')}]`
}

async function fetchJsonOrThrow(url, options) {
  const response = await fetch(url, options)
  const contentType = (response.headers.get('content-type') || '').toLowerCase()

  if (!response.ok) {
    let detail = ''
    if (contentType.includes('application/json')) {
      try {
        const errJson = await response.json()
        detail = errJson?.detail || errJson?.message || ''
      } catch {
        // Ignore parse errors on error payloads
      }
    }
    throw new Error(
      `Request failed (HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}) for ${url}${detail ? `: ${detail}` : ''}`,
    )
  }

  if (!contentType.includes('application/json')) {
    throw new Error(
      `Expected JSON from ${url}, but received "${contentType || 'unknown'}" (HTTP ${response.status}).`,
    )
  }

  return response.json()
}

export default function App() {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL)
  const [glbUrl, setGlbUrl] = useState(null)
  const [objects, setObjects] = useState([])
  const [selectedObjectId, setSelectedObjectId] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [activeSource, setActiveSource] = useState('')

  const [measureMode, setMeasureMode] = useState(false)
  const [measurePoints, setMeasurePoints] = useState([])

  const fileInputRef = useRef(null)

  const selectedObject =
    objects.find((obj, idx) => (obj.id ?? idx) === selectedObjectId) ?? null

  const measuredDistance =
    measurePoints.length === 2
      ? measurePoints[0].distanceTo(measurePoints[1])
      : null

  const handleSelectMeasurePoint = useCallback((point) => {
    setMeasurePoints((prev) => (prev.length >= 2 ? [point] : [...prev, point]))
  }, [])

  const toggleMeasureMode = () => {
    setMeasureMode((prev) => {
      if (prev) {
        setMeasurePoints([])
      }
      return !prev
    })
  }

  const handleUploadFile = async (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image file (PNG, JPG, WEBP).')
      return
    }

    const baseUrl = apiUrl.trim().replace(/\/+$/, '')
    if (!baseUrl) {
      setError('Please enter a valid backend API URL.')
      return
    }

    setError('')
    setIsLoading(true)
    setSelectedObjectId(null)
    setMeasurePoints([])

    try {
      const formData = new FormData()
      formData.append('file', file)

      const data = await fetchJsonOrThrow(`${baseUrl}/reconstruct`, {
        method: 'POST',
        body: formData,
      })
      setGlbUrl(data.glb_url)
      setObjects(Array.isArray(data.objects) ? data.objects : [])
      setActiveSource(file.name)
    } catch (err) {
      setError(err?.message || 'Failed to reconstruct room.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleLoadOfflineDemo = useCallback(async () => {
    setError('')
    setIsLoading(true)
    setSelectedObjectId(null)
    setMeasurePoints([])

    try {
      const data = await fetchJsonOrThrow('/demo/room.json')
      const parsedObjects = Array.isArray(data)
        ? data
        : Array.isArray(data.objects)
          ? data.objects
          : []

      setGlbUrl('/demo/room.glb')
      setObjects(parsedObjects)
      setActiveSource('Offline Demo (/demo/room.glb)')
    } catch (err) {
      setError(err?.message || 'Failed to load offline demo.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!DEFAULT_API_URL) {
      handleLoadOfflineDemo()
    }
  }, [handleLoadOfflineDemo])

  const handleDrop = (event) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      handleUploadFile(file)
    }
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Left Sidebar */}
      <aside className="z-20 flex h-full w-96 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/95 backdrop-blur-md">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
              <Box className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-white">
                OmniRoom 3D
              </h1>
              <p className="text-xs text-slate-400">
                Indoor Room Reconstruction
              </p>
            </div>
          </div>
          {activeSource && (
            <span className="max-w-[120px] truncate rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-300">
              {activeSource}
            </span>
          )}
        </div>

        {/* Controls Section */}
        <div className="space-y-4 border-b border-slate-800 p-5">
          {/* Backend URL Input */}
          <div>
            <label
              htmlFor="api-url"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300"
            >
              <Globe className="h-3.5 w-3.5 text-sky-400" />
              Backend API URL (Colab / Tunnel)
            </label>
            <input
              id="api-url"
              type="url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://your-colab-tunnel.trycloudflare.com"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
            />
          </div>

          {/* Image Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isLoading && fileInputRef.current?.click()}
            className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
              isDragging
                ? 'border-sky-400 bg-sky-500/10'
                : 'border-slate-700 bg-slate-950/60 hover:border-slate-500 hover:bg-slate-950'
            } ${isLoading ? 'pointer-events-none opacity-70' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleUploadFile(file)
                e.target.value = ''
              }}
            />
            {isLoading ? (
              <>
                <Loader2 className="mb-2 h-7 w-7 animate-spin text-sky-400" />
                <p className="text-xs font-medium text-slate-200">
                  Reconstructing 3D scene...
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Running depth & segmentation
                </p>
              </>
            ) : (
              <>
                <Upload className="mb-2 h-7 w-7 text-slate-400 transition group-hover:text-sky-400" />
                <p className="text-xs font-medium text-slate-200">
                  Drop an indoor image or click to upload
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Sends POST to /reconstruct
                </p>
              </>
            )}
          </div>

          {/* Offline Demo Button */}
          <button
            type="button"
            onClick={handleLoadOfflineDemo}
            disabled={isLoading}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
          >
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            Load Offline Demo
          </button>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span className="break-words">{error}</span>
            </div>
          )}
        </div>

        {/* Detected Objects List */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              Detected Objects
            </div>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
              {objects.length}
            </span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto px-5 pb-5">
            {objects.length === 0 ? (
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-4 text-center text-xs text-slate-500">
                No objects loaded yet. Upload a room image or load the offline demo.
              </div>
            ) : (
              objects.map((obj, index) => {
                const objKey = obj.id ?? index
                const isSelected = selectedObjectId === objKey
                const dims = obj.bbox_3d?.dimensions_m

                return (
                  <button
                    key={objKey}
                    type="button"
                    onClick={() =>
                      setSelectedObjectId(isSelected ? null : objKey)
                    }
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-sky-500/70 bg-sky-500/10'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium capitalize text-white">
                        {obj.label}
                      </span>
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        {((obj.confidence ?? 0) * 100).toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Points: {obj.num_points ?? '—'}</span>
                      {dims && (
                        <span className="font-mono text-sky-300">
                          {dims.width_m?.toFixed(2)}m × {dims.height_m?.toFixed(2)}m ×{' '}
                          {dims.depth_m?.toFixed(2)}m
                        </span>
                      )}
                    </div>

                    {obj.bbox_3d && (
                      <div className="mt-2 space-y-0.5 border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-500">
                        <div>Center: {formatVec3(obj.bbox_3d.center)}</div>
                        <div>Min: {formatVec3(obj.bbox_3d.min_bound)}</div>
                        <div>Max: {formatVec3(obj.bbox_3d.max_bound)}</div>
                      </div>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      </aside>

      {/* Main 3D Viewport */}
      <main className="relative flex-1 bg-slate-950">
        {/* Top-right Toolbar */}
        <div className="pointer-events-none absolute right-5 top-5 z-10 flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMeasureMode}
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur transition ${
                measureMode
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:bg-slate-800'
              }`}
            >
              <Ruler className="h-4 w-4 text-sky-400" />
              {measureMode ? 'Measuring (Click 2 Points)' : 'Measure Distance'}
            </button>

            {measurePoints.length > 0 && (
              <button
                type="button"
                onClick={() => setMeasurePoints([])}
                title="Clear measurement"
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-2 text-xs text-slate-300 shadow-lg backdrop-blur transition hover:border-rose-500/50 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          {measureMode && (
            <div className="pointer-events-auto rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-slate-300 shadow-lg backdrop-blur">
              {measurePoints.length === 0 && 'Click first point on the 3D mesh'}
              {measurePoints.length === 1 && 'Click second point on the 3D mesh'}
              {measuredDistance !== null && (
                <span className="font-semibold text-sky-300">
                  Distance: {measuredDistance.toFixed(3)} meters
                </span>
              )}
            </div>
          )}
        </div>

        {/* Empty State Hint */}
        {!glbUrl && !isLoading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 px-6 py-5 text-center backdrop-blur">
              <Box className="mx-auto mb-2 h-8 w-8 text-sky-400/80" />
              <p className="text-sm font-medium text-slate-200">
                No 3D Room Loaded
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Upload an indoor photo or click &ldquo;Load Offline Demo&rdquo; to inspect a 3D mesh.
              </p>
            </div>
          </div>
        )}

        <RoomScene
          glbUrl={glbUrl}
          measureMode={measureMode}
          measurePoints={measurePoints}
          onSelectMeasurePoint={handleSelectMeasurePoint}
          selectedObject={selectedObject}
        />
      </main>
    </div>
  )
}
