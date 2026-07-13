import React from 'react';
import { AlertCircle } from 'lucide-react';

const VaultConfirmDialog = ({ dialog, onClose }) => (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
        <div className="bg-[#0d1117] border border-white/[0.06] rounded-2xl w-full max-w-md shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden">
            <div className={`h-[2px] bg-gradient-to-r ${dialog.variant === 'danger'
                ? 'from-rose-500/70 via-rose-400/30 to-transparent'
                : 'from-indigo-500/70 via-indigo-400/30 to-transparent'
                }`}
            />
            <div className="px-6 py-5 flex items-start gap-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shadow-inner ${dialog.variant === 'danger'
                    ? 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                    : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300'
                    }`}
                >
                    <AlertCircle className="w-5 h-5" />
                </div>
                <div className="flex-1">
                    <h3 className="text-[17px] font-bold text-white tracking-tight">{dialog.title}</h3>
                    <p className="text-[13px] text-gray-400 mt-1.5 leading-relaxed">{dialog.description}</p>
                </div>
                <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/5 text-gray-500 hover:text-white transition-all text-lg">&times;</button>
            </div>
            <div className="px-6 py-4 border-t border-white/[0.06] flex gap-3 justify-end bg-[#0a0e13]">
                <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all text-[13px]"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={async () => {
                        const action = dialog.onConfirm;
                        onClose();
                        if (typeof action === 'function') {
                            await action();
                        }
                    }}
                    className={`px-4 py-2 rounded-lg font-semibold text-[13px] text-white transition-all ${dialog.variant === 'danger'
                        ? 'bg-rose-600 hover:bg-rose-500'
                        : 'bg-indigo-600 hover:bg-indigo-500'
                        }`}
                >
                    {dialog.confirmLabel}
                </button>
            </div>
        </div>
    </div>
);

export default VaultConfirmDialog;
