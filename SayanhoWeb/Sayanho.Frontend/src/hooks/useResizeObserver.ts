import { useEffect, useState, useRef } from 'react';

export const useResizeObserver = <T extends HTMLElement>() => {
    const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
    const ref = useRef<T>(null);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;

        const updateFromRect = () => {
            const rect = element.getBoundingClientRect();
            const width = Math.round(rect.width);
            const height = Math.round(rect.height);
            if (width > 0 && height > 0) {
                setDimensions(prev =>
                    prev && prev.width === width && prev.height === height ? prev : { width, height }
                );
            }
        };

        updateFromRect();

        const observer = new ResizeObserver((entries) => {
            if (!entries || entries.length === 0) return;
            const { width, height } = entries[0].contentRect;
            const w = Math.round(width);
            const h = Math.round(height);
            if (w > 0 && h > 0) {
                setDimensions(prev =>
                    prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }
                );
            }
        });

        observer.observe(element);
        window.addEventListener('resize', updateFromRect);

        return () => {
            observer.disconnect();
            window.removeEventListener('resize', updateFromRect);
        };
    }, []);

    return { ref, width: dimensions?.width || 0, height: dimensions?.height || 0 };
};
