import { AlertTriangle } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  destructive = true,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <ModalDialog open={open} onClose={onClose} title={title} size="sm">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              destructive ? 'bg-red-50 text-[#E5484D]' : 'bg-amber-50 text-amber-600'
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <p className="text-sm leading-relaxed text-gray-700">{message}</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#F2F4F5] py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-200 transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            className={`rounded-full py-2.5 text-xs font-extrabold text-white transition ${
              destructive
                ? 'bg-[#E5484D] hover:bg-red-700'
                : 'bg-[#134E3E] hover:bg-[#0E3B2F]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
