import React from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import { Download, CheckCircle, AlertTriangle } from 'lucide-react';

interface AutoRatingResultDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onDownloadReport: () => void;
    success: boolean;
    message?: string;
    processLog?: string;
}

export const AutoRatingResultDialog: React.FC<AutoRatingResultDialogProps> = ({
    isOpen,
    onClose,
    onDownloadReport,
    success,
    message,
    processLog
}) => {
    const { colors, theme } = useTheme();

    if (!isOpen) return null;

    return createPortal(
        <div
            data-modal-open="true"
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999]"
            onClick={onClose}
        >
            <div
                className="rounded-xl shadow-2xl border w-[600px] max-w-[95vw] max-h-[85vh] flex flex-col overflow-hidden animate-slide-in-top"
                style={{
                    backgroundColor: theme === 'dark' ? '#0d131f' : '#ffffff',
                    borderColor: colors.border
                }}
                onClick={e => e.stopPropagation()}
            >
                <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center text-center gap-4">
                    {success ? (
                        <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center">
                            <CheckCircle size={32} className="text-green-600" />
                        </div>
                    ) : (
                        <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
                            <AlertTriangle size={32} className="text-red-600" />
                        </div>
                    )}

                    <h2 className="text-xl font-bold" style={{ color: colors.text }}>
                        {success ? 'Auto-Rating Complete' : 'Auto-Rating Failed'}
                    </h2>

                    <p className="text-sm opacity-80" style={{ color: colors.text }}>
                        {message || (success
                            ? 'Component ratings have been successfully updated based on network analysis.'
                            : 'An error occurred during auto-rating.')}
                    </p>

                    {/* Process Log */}
                    {processLog && (
                        <div className="w-full mt-4 text-left">
                            <h3 className="text-sm font-semibold mb-2" style={{ color: colors.text }}>Auto-Rating Process Log</h3>
                            <div className="w-full h-48 overflow-y-auto p-3 text-xs font-mono rounded bg-black/10 dark:bg-black/30 whitespace-pre-wrap" style={{ color: colors.text }}>
                                {processLog}
                            </div>
                        </div>
                    )}

                    {success && (
                        <button
                            onClick={onDownloadReport}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors w-full justify-center mt-2"
                        >
                            <Download size={18} />
                            Download Comprehensive Report
                        </button>
                    )}

                    <button
                        onClick={onClose}
                        className="text-sm hover:underline mt-2"
                        style={{ color: colors.text }}
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};
