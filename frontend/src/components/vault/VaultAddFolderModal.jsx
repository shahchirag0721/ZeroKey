import React from 'react';
import { AlertCircle } from 'lucide-react';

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
    <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
        <div className="bg-[#0d1117] border border-white/[0.06] rounded-2xl w-full max-w-md shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.06] flex justify-between items-center">
                <h3 className="text-lg font-bold text-white tracking-tight">Add to folder</h3>
                <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/5 text-gray-500 hover:text-white transition-all text-lg">&times;</button>
            </div>
            <form onSubmit={onSubmit} className="p-6 space-y-4">
                <p className="text-[12px] text-gray-400">
                    Choose a folder that you would like to add the {selectedCount} selected item{selectedCount === 1 ? '' : 's'} to.
                </p>
                <div className="relative">
                    <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Select folder</label>
                    <select
                        value={addFolderValue}
                        onChange={(event) => onAddFolderValueChange(event.target.value)}
                        className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all"
                    >
                        <option value="nofolder" className="bg-[#161b22] text-white">No folder</option>
                        {sortedFolders.map((folderName) => (
                            <option key={folderName} value={folderName} className="bg-[#161b22] text-white">
                                {folderName}
                            </option>
                        ))}
                    </select>
                </div>
                {addFolderError && (
                    <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[12px] font-medium flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" /> {addFolderError}
                    </div>
                )}
                <div className="flex gap-3 pt-2">
                    <button
                        type="submit"
                        disabled={addFolderSaving}
                        className="px-5 py-2.5 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-semibold transition-all text-[13px] bg-indigo-600 hover:bg-indigo-500"
                    >
                        {addFolderSaving ? 'Saving...' : 'Save'}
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

export default VaultAddFolderModal;
