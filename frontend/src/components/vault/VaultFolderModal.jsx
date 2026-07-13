import React from 'react';
import { AlertCircle } from 'lucide-react';

const VaultFolderModal = ({
    onClose,
    onSubmit,
    folderInputRef,
    newFolderName,
    onNewFolderNameChange,
    folderError,
    canSave,
}) => (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
        <div className="bg-background/80 backdrop-blur-3xl border border-white/[0.06] rounded-[2rem] shadow-neon w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.06] flex justify-between items-center">
                <h3 className="text-lg font-bold text-white tracking-tight">New folder</h3>
                <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/5 text-gray-500 hover:text-white transition-all text-lg">&times;</button>
            </div>
            <form onSubmit={onSubmit} className="p-6 space-y-4">
                <div className="relative">
                    <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder name (required)</label>
                    <input
                        ref={folderInputRef}
                        type="text"
                        autoFocus
                        value={newFolderName}
                        onChange={(event) => onNewFolderNameChange(event.target.value)}
                        autoComplete="off"
                        className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                        placeholder="e.g. Social/Forums"
                    />
                </div>
                <p className="text-[12px] text-gray-500">
                    Nest a folder by adding the parent folder&apos;s name followed by a &quot;/&quot;. Example: Social/Forums
                </p>
                {folderError && (
                    <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[12px] font-medium flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" /> {folderError}
                    </div>
                )}
                <div className="flex gap-3 pt-2">
                    <button
                        type="submit"
                        disabled={!canSave}
                        className="px-5 py-2.5 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-semibold transition-all text-[13px] bg-indigo-600 hover:bg-indigo-500"
                    >
                        Save
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2.5 rounded-lg font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all text-[13px]"
                    >
                        Cancel
                    </button>
                </div>
            </form>
        </div>
    </div>
);

export default VaultFolderModal;
