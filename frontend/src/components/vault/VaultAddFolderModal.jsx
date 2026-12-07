import React from 'react';
import { AlertCircle } from 'lucide-react';
import VaultFolderShell from './VaultFolderShell';

const VaultAddFolderModal = ({
    onClose,
    onSubmit,
    selectedCount,
    addFolderValue,
    onAddFolderValueChange,
    sortedFolders,
    addFolderError,
    addFolderSaving,
}) => (
    <VaultFolderShell moving busy={addFolderSaving} count={selectedCount} onClose={onClose}>
            <form onSubmit={onSubmit} className="p-6 space-y-4">
                <p className="text-[12px] text-muted-foreground">
                    Choose a folder that you would like to add the {selectedCount} selected item{selectedCount === 1 ? '' : 's'} to.
                </p>
                <div className="relative">
                    <label htmlFor="vault-move-folder">Select folder</label>
                    <select
                        id="vault-move-folder"
                        disabled={addFolderSaving}
                        value={addFolderValue}
                        onChange={(event) => onAddFolderValueChange(event.target.value)}
                        className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all"
                    >
                        <option value="nofolder" className="bg-card text-foreground">No folder</option>
                        {sortedFolders.map((folderName) => (
                            <option key={folderName} value={folderName} className="bg-card text-foreground">
                                {folderName}
                            </option>
                        ))}
                    </select>
                </div>
                {addFolderError && (
                    <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 text-[12px] font-medium flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" /> {addFolderError}
                    </div>
                )}
                <div className="flex gap-3 pt-2">
                    <button
                        type="submit"
                        disabled={addFolderSaving}
                        className="px-5 py-2.5 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground rounded-lg font-semibold transition-all text-[13px] bg-indigo-600 hover:bg-indigo-500"
                    >
                        {addFolderSaving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                        type="button"
                        disabled={addFolderSaving}
                        onClick={onClose}
                        className="px-5 py-2.5 rounded-lg font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-all text-[13px]"
                    >
                        Cancel
                    </button>
                </div>
            </form>
    </VaultFolderShell>
);

export default VaultAddFolderModal;
