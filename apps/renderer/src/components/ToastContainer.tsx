import { AlertCircle, AlertTriangle, Check, Info, X } from "lucide-react";
import { useToastStore } from "../stores/toast-store";

const ICON_MAP = {
  info: Info,
  success: Check,
  error: AlertCircle,
  warning: AlertTriangle,
};

const COLOR_MAP = {
  info: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  error: "border-red-500/30 bg-red-500/10 text-red-400",
  warning: "border-yellow-500/30 bg-yellow-500/10 text-yellow-400",
};

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);
  const removeToast = useToastStore((state) => state.removeToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="fixed right-4 bottom-16 z-50 flex flex-col gap-2">
      {toasts.map((toast) => {
        const Icon = ICON_MAP[toast.type];

        return (
          <div
            className={`animate-in slide-in-from-right flex items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-lg backdrop-blur-sm ${COLOR_MAP[toast.type]}`}
            key={toast.id}
          >
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action ? (
              <button
                className="shrink-0 rounded border border-current/20 px-2 py-1 text-[11px] font-medium transition hover:bg-white/10"
                onClick={() => {
                  toast.action?.onClick();
                  if (toast.action?.dismissOnClick !== false) {
                    removeToast(toast.id);
                  }
                }}
                type="button"
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              className="shrink-0 rounded p-0.5 hover:bg-white/10"
              onClick={() => removeToast(toast.id)}
              type="button"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
