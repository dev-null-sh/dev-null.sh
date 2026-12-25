import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { imageReference } from '@/lib/image-references';
import { insertAtSelection } from '@/lib/text-selection';

type InsertImage = (index: number, alt: string | null) => void;

/**
 * Inserts a reference to an attached image where the caret was, the same way an emoji or a markdown format is inserted.
 */
export function useImageInsertion({
    body,
    updateBody,
    textareaRef,
    maxLength,
}: {
    body: string;
    updateBody: (body: string) => void;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    maxLength: number;
}): { insertImage: InsertImage } {
    const caret = useRef<number | null>(null);

    useLayoutEffect(() => {
        const element = textareaRef.current;

        if (caret.current === null || element === null) {
            return;
        }

        element.focus();
        element.setSelectionRange(caret.current, caret.current);
        caret.current = null;
    }, [body, textareaRef]);

    const insertImage: InsertImage = (index, alt) => {
        const element = textareaRef.current;
        const inserted = insertAtSelection(
            body,
            element,
            imageReference(index, alt),
            maxLength,
        );

        if (inserted === null) {
            return;
        }

        if (inserted.value === body) {
            caret.current = null;

            if (element !== null) {
                element.focus();
                element.setSelectionRange(inserted.caret, inserted.caret);
            }

            return;
        }

        caret.current = inserted.caret;
        updateBody(inserted.value);
    };

    return { insertImage };
}
