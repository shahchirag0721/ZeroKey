import React from 'react';
import { AlertCircle } from 'lucide-react';
import VaultFolderShell from './VaultFolderShell';

const VaultFolderModal = ({
    onClose,
    onSubmit,
    folderInputRef,
    newFolderName,
    onNewFolderNameChange,
    folderError,
    canSave,
}) => (
    <VaultFolderShell onClose={onClose}>
            <form onSubmit={onSubmit} className="p-6 space-y-4">
                <div className="relative">
                    <label htmlFor="vault-new-folder">Folder name (required)</label>
                    <input
                        id="vault-new-folder"
                        ref={folderInputRef}
                        type="text"
                        autoFocus
                        value={newFolderName}
                        onChange={(event) => onNewFolderNameChange(event.target.value)}
                        autoComplete="off"
                        className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                        placeholder="e.g. Social/Forums"
                    />
                </div>
                <p className="text-[12px] text-muted-foreground">
                    Nest a folder by adding the parent folder&apos;s name followed by a &quot;/&quot;. Example: Social/Forums
                </p>
                {folderError && (
                    <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 text-[12px] font-medium flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" /> {folderError}
                    </div>
                )}
                <div className="flex gap-3 pt-2">
                    <button
                        type="submit"
                        disabled={!canSave}
                        className="px-5 py-2.5 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground rounded-lg font-semibold transition-all text-[13px] bg-indigo-600 hover:bg-indigo-500"
                    >
                        Save
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2.5 rounded-lg font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-all text-[13px]"
                    >
                        Cancel
                    </button>
                </div>
            </form>
    </VaultFolderShell>
);

export default VaultFolderModal;
