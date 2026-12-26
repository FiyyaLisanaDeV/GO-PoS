import { Sparkles } from 'lucide-react';
import { parseReleaseNotes, type ReleaseNoteItem } from '../services/updater/appUpdater';

interface ReleaseNotesListProps {
  items?: ReleaseNoteItem[];
  rawNotes?: string;
  emptyText?: string;
  maxHeightClass?: string;
}

export function ReleaseNotesList({
  items,
  rawNotes,
  emptyText = 'Perbaikan stabilitas, keamanan, dan peningkatan performa aplikasi GO PoS.',
  maxHeightClass = 'max-h-56',
}: ReleaseNotesListProps) {
  const resolved = items && items.length > 0 ? items : parseReleaseNotes(rawNotes);

  if (resolved.length === 0) {
    return (
      <div className="rounded-xl border border-gray-100 bg-[#F8FAFC] p-3.5 text-xs text-gray-600">
        {emptyText}
      </div>
    );
  }

  return (
    <div className={`${maxHeightClass} overflow-y-auto rounded-xl border border-emerald-100 bg-[#F4FAF7] p-3.5 space-y-2`}>
      <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-brand-primary">
        <Sparkles className="h-3.5 w-3.5" />
        <span>Keterangan Pembaruan (Yang Baru)</span>
      </div>
      <ul className="space-y-1.5 text-xs text-gray-700">
        {resolved.map((item, idx) => (
          <li key={`${item.category ?? 'item'}-${idx}`} className="flex items-start gap-2 leading-relaxed">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-emerald" />
            <span>
              {item.category && (
                <span className="mr-1.5 inline-block rounded bg-brand-primary/10 px-1.5 py-0.5 text-[10px] font-extrabold text-brand-primary">
                  {item.category}
                </span>
              )}
              <span>{item.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
