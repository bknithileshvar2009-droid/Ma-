import { useMemo, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import {
  Calendar,
  FolderHeart,
  ImagePlus,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { uploadPrivateMedia } from '../lib/media';
import type { MemoryPin, Profile } from '../types/ma2';

interface MemoryMapViewProps {
  currentUser: Profile;
  isAdmin: boolean;
  friends: Profile[];
  memoryPins: MemoryPin[];
}

const CITY_PRESETS: Array<{ label: string; lat: number; lng: number }> = [
  { label: 'New York, USA', lat: 40.7128, lng: -74.006 },
  { label: 'London, UK', lat: 51.5074, lng: -0.1278 },
  { label: 'Paris, France', lat: 48.8566, lng: 2.3522 },
  { label: 'Tokyo, Japan', lat: 35.6762, lng: 139.6503 },
  { label: 'Bengaluru, India', lat: 12.9716, lng: 77.5946 },
  { label: 'Sydney, Australia', lat: -33.8688, lng: 151.2093 },
  { label: 'Toronto, Canada', lat: 43.6532, lng: -79.3832 },
  { label: 'Singapore', lat: 1.3521, lng: 103.8198 },
];

function projectCoords(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng + 180) / 360) * 1000;
  const y = ((90 - lat) / 180) * 500;
  return { x, y };
}

export function MemoryMapView({ currentUser, isAdmin, friends, memoryPins }: MemoryMapViewProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [pickOnMap, setPickOnMap] = useState(false);

  const [selectedPinId, setSelectedPinId] = useState<string>(memoryPins[0]?.id || '');
  const [searchMember, setSearchMember] = useState('');
  const [filterCollection, setFilterCollection] = useState('all');
  const [filterDate, setFilterDate] = useState('');

  // Form state
  const [title, setTitle] = useState('');
  const [placeName, setPlaceName] = useState('New York, USA');
  const [lat, setLat] = useState(40.7128);
  const [lng, setLng] = useState(-74.006);
  const [collectionName, setCollectionName] = useState('Core Memories');
  const [memoryDate, setMemoryDate] = useState(new Date().toISOString().slice(0, 10));
  const [caption, setCaption] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const collections = useMemo(() => {
    const set = new Set<string>();
    for (const p of memoryPins) {
      if (p.collectionName) set.add(p.collectionName);
    }
    return Array.from(set);
  }, [memoryPins]);

  const filteredPins = useMemo(() => {
    const q = searchMember.trim().toLowerCase();
    return memoryPins.filter((pin) => {
      if (filterCollection !== 'all' && pin.collectionName !== filterCollection) return false;
      if (filterDate && !pin.memoryDate.startsWith(filterDate)) return false;
      if (q) {
        const hay = `${pin.authorName} ${pin.authorUsername} ${pin.placeName} ${pin.title} ${pin.caption}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [memoryPins, filterCollection, filterDate, searchMember]);

  const selectedPin = useMemo(
    () => filteredPins.find((p) => p.id === selectedPinId) || filteredPins[0] || null,
    [filteredPins, selectedPinId],
  );

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pickOnMap) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * 1000;
    const svgY = ((e.clientY - rect.top) / rect.height) * 500;
    // Invert pan & zoom transform
    const baseX = (svgX - 500 - pan.x) / zoom + 500;
    const baseY = (svgY - 250 - pan.y) / zoom + 250;
    const nextLng = Number((((baseX / 1000) * 360) - 180).toFixed(4));
    const nextLat = Number((90 - ((baseY / 500) * 180)).toFixed(4));
    setLat(Math.max(-85, Math.min(85, nextLat)));
    setLng(Math.max(-180, Math.min(180, nextLng)));
    setPickOnMap(false);
  };

  const handleCreatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !placeName.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      let mediaUrl = '';
      if (mediaFile) {
        const uploaded = await uploadPrivateMedia(mediaFile, 'gallery', currentUser.uid);
        mediaUrl = uploaded.url;
      }
      const ref = await addDoc(collection(db, 'memory_pins'), {
        authorUid: currentUser.uid,
        authorName: currentUser.displayName,
        authorUsername: currentUser.username,
        title: title.trim(),
        caption: caption.trim(),
        placeName: placeName.trim(),
        lat: Number(lat) || 0,
        lng: Number(lng) || 0,
        collectionName: collectionName.trim() || 'Core Memories',
        memoryDate: memoryDate.slice(0, 10),
        mediaUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedPinId(ref.id);
      setTitle('');
      setCaption('');
      setMediaFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save memory pin.');
      handleFirestoreError(err, OperationType.CREATE, 'memory_pins');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Privacy Banner + Filters */}
      <section className="ma2-glass rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 text-blue-500" />
              MA² Private Memory Map
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <Shield className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              Privacy-first: MA² never tracks live GPS. Only voluntary places you pin appear here.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {filteredPins.length} pins • {collections.length} collections
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchMember}
              onChange={(e) => setSearchMember(e.target.value)}
              placeholder={`Search member or place (${friends.length} friends)...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl ma2-input text-xs"
            />
          </div>

          <select
            value={filterCollection}
            onChange={(e) => setFilterCollection(e.target.value)}
            className="px-3 py-2 rounded-xl ma2-input text-xs"
          >
            <option value="all">All Memory Collections</option>
            {collections.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="month"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              aria-label="Filter memories by month"
              className="flex-1 px-3 py-2 rounded-xl ma2-input text-xs"
            />
            {filterDate && (
              <button
                type="button"
                onClick={() => setFilterDate('')}
                className="text-xs text-blue-600 dark:text-blue-400"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Interactive Vector World Map */}
        <div className="xl:col-span-2 space-y-4">
          <div className="ma2-glass rounded-3xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.35).toFixed(2))))}
                  className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/5 text-xs"
                  aria-label="Zoom in"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
                  className="p-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/5 text-xs"
                  aria-label="Zoom out"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/5 text-xs inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPickOnMap((p) => !p)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                  pickOnMap
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/5 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Navigation className="w-3.5 h-3.5" />
                {pickOnMap ? 'Click anywhere on map...' : 'Pick Spot on Map'}
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-[#050B1A] relative">
              <svg
                viewBox="0 0 1000 500"
                className={`w-full h-[320px] sm:h-[400px] select-none ${
                  pickOnMap ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
                onClick={handleMapClick}
                onMouseDown={(e) => {
                  if (pickOnMap) return;
                  setDragging(true);
                  dragOriginRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
                }}
                onMouseMove={(e) => {
                  if (!dragging || !dragOriginRef.current) return;
                  setPan({
                    x: Math.max(-420, Math.min(420, e.clientX - dragOriginRef.current.x)),
                    y: Math.max(-220, Math.min(220, e.clientY - dragOriginRef.current.y)),
                  });
                }}
                onMouseUp={() => setDragging(false)}
                onMouseLeave={() => setDragging(false)}
              >
                <defs>
                  <radialGradient id="ma2Ocean" cx="50%" cy="45%" r="70%">
                    <stop offset="0%" stopColor="#0F1C3F" />
                    <stop offset="100%" stopColor="#050814" />
                  </radialGradient>
                </defs>
                <rect width="1000" height="500" fill="url(#ma2Ocean)" />

                <g transform={`translate(${500 + pan.x}, ${250 + pan.y}) scale(${zoom}) translate(-500, -250)`}>
                  {/* Subtle lat/lng grid */}
                  {[100, 200, 300, 400].map((y) => (
                    <line key={y} x1="0" y1={y} x2="1000" y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
                  ))}
                  {[200, 400, 600, 800].map((x) => (
                    <line key={x} x1={x} y1="0" x2={x} y2="500" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
                  ))}

                  {/* Simplified stylized continents */}
                  <g fill="#1E293B" stroke="#3B82F6" strokeOpacity="0.35" strokeWidth="1.2">
                    {/* North America */}
                    <path d="M95,70 L245,55 L295,115 L250,185 L210,220 L165,205 L125,155 Z" />
                    {/* South America */}
                    <path d="M235,245 L305,255 L340,330 L295,435 L255,415 L235,320 Z" />
                    {/* Europe */}
                    <path d="M445,75 L545,65 L560,130 L495,150 L450,135 Z" />
                    {/* Africa */}
                    <path d="M450,165 L565,165 L605,245 L565,365 L510,375 L470,280 L435,215 Z" />
                    {/* Asia */}
                    <path d="M555,65 L830,75 L880,160 L815,240 L725,255 L645,220 L575,165 Z" />
                    {/* Australia */}
                    <path d="M775,305 L885,300 L905,375 L820,395 L770,355 Z" />
                  </g>

                  {/* Draft Pin Preview */}
                  {(() => {
                    const p = projectCoords(lat, lng);
                    return (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={5 / zoom}
                        fill="none"
                        stroke="#10B981"
                        strokeWidth={2 / zoom}
                        strokeDasharray="3 2"
                      />
                    );
                  })()}

                  {/* Memory Pins */}
                  {filteredPins.map((pin) => {
                    const { x, y } = projectCoords(pin.lat, pin.lng);
                    const active = selectedPin?.id === pin.id;
                    return (
                      <g
                        key={pin.id}
                        transform={`translate(${x}, ${y})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPinId(pin.id);
                        }}
                        className="cursor-pointer"
                      >
                        {active && (
                          <circle r={14 / zoom} fill="rgba(59,130,246,0.28)" />
                        )}
                        <circle
                          r={(active ? 7 : 5) / zoom}
                          fill={active ? '#F59E0B' : '#3B82F6'}
                          stroke="#FFFFFF"
                          strokeWidth={1.6 / zoom}
                        />
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>
          </div>

          {/* Selected Pin Details */}
          {selectedPin && (
            <div className="ma2-glass rounded-3xl p-5 flex flex-col sm:flex-row gap-4">
              {selectedPin.mediaUrl && (
                <img
                  src={selectedPin.mediaUrl}
                  alt={selectedPin.title}
                  className="w-full sm:w-44 h-36 object-cover rounded-2xl shrink-0"
                />
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono uppercase text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                      <FolderHeart className="w-3.5 h-3.5" />
                      {selectedPin.collectionName} • {selectedPin.memoryDate}
                    </span>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {selectedPin.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedPin.placeName} ({selectedPin.lat.toFixed(2)}, {selectedPin.lng.toFixed(2)}) • Pinned by{' '}
                      {selectedPin.authorName}
                    </p>
                  </div>
                  {(selectedPin.authorUid === currentUser.uid || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'memory_pins', selectedPin.id))}
                      aria-label="Delete memory pin"
                      className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {selectedPin.caption && (
                  <p className="text-sm text-slate-700 dark:text-slate-200">{selectedPin.caption}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Pin Voluntary Memory Form + Memory List */}
        <div className="space-y-6">
          <form onSubmit={handleCreatePin} className="ma2-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Add Voluntary Memory Pin
            </h3>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-200">
                {error}
              </div>
            )}

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Memory title (e.g. Summer Rooftop)"
              maxLength={100}
              required
              className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
            />

            <div>
              <label className="block text-[11px] font-mono uppercase text-slate-500 mb-1">
                City Preset or Custom Place
              </label>
              <select
                value=""
                onChange={(e) => {
                  const preset = CITY_PRESETS.find((c) => c.label === e.target.value);
                  if (preset) {
                    setPlaceName(preset.label);
                    setLat(preset.lat);
                    setLng(preset.lng);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl ma2-input text-xs mb-2"
              >
                <option value="">Jump to a city preset...</option>
                {CITY_PRESETS.map((c) => (
                  <option key={c.label} value={c.label}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="Place name"
                maxLength={100}
                required
                className="w-full px-3 py-2 rounded-xl ma2-input text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Lat</label>
                <input
                  type="number"
                  step="0.0001"
                  min={-90}
                  max={90}
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-xl ma2-input text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Lng</label>
                <input
                  type="number"
                  step="0.0001"
                  min={-180}
                  max={180}
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-xl ma2-input text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={collectionName}
                onChange={(e) => setCollectionName(e.target.value)}
                placeholder="Collection name"
                maxLength={60}
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              />
              <input
                type="date"
                value={memoryDate}
                onChange={(e) => setMemoryDate(e.target.value)}
                required
                className="px-3 py-2 rounded-xl ma2-input text-xs"
              />
            </div>

            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write the story behind this place..."
              rows={2}
              maxLength={800}
              className="w-full px-3 py-2 rounded-xl ma2-input text-xs resize-none"
            />

            <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-white/20 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <ImagePlus className="w-4 h-4 text-blue-500" />
              <span className="truncate">{mediaFile ? mediaFile.name : 'Attach photo (optional)'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium"
            >
              {submitting ? 'Pinning...' : 'Pin to Memory Map'}
            </button>
          </form>

          <section className="ma2-glass rounded-3xl p-4 space-y-2 max-h-[300px] overflow-y-auto">
            <p className="text-xs font-mono uppercase text-slate-500 px-1">
              Pinned Places ({filteredPins.length})
            </p>
            {filteredPins.map((pin) => (
              <button
                key={pin.id}
                type="button"
                onClick={() => setSelectedPinId(pin.id)}
                className={`w-full p-2.5 rounded-xl border text-left transition-colors ${
                  selectedPin?.id === pin.id
                    ? 'border-blue-500/40 bg-blue-500/10'
                    : 'border-slate-200 dark:border-white/10 hover:bg-slate-100/70 dark:hover:bg-white/5'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {pin.title}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {pin.placeName} • {pin.authorName}
                </p>
              </button>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
