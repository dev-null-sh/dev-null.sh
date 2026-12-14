/// <reference types="node" />
import assert from 'node:assert/strict';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { test, vi } from 'vite-plus/test';

let state: unknown[] = [];
let cursor = 0;

vi.doMock('react', () => ({
    ...React,
    useRef: (initial: unknown) => {
        const index = cursor++;
        if (!(index in state)) {
            state[index] = { current: initial };
        }
        return state[index];
    },
    useState: (initial: unknown) => {
        const index = cursor++;
        if (!(index in state)) {
            state[index] = typeof initial === 'function' ? initial() : initial;
        }
        return [
            state[index],
            (value: unknown) => {
                state[index] =
                    typeof value === 'function' ? value(state[index]) : value;
            },
        ];
    },
}));

const { CommitPastelGiversDialog } =
    await import('../../resources/js/components/commit-pastel-givers-dialog');

type Element = ReactElement<Record<string, unknown>>;

function elements(node: ReactNode): Element[] {
    if (!React.isValidElement(node)) {
        return [];
    }
    const element = node as Element;
    return [
        element,
        ...React.Children.toArray(element.props.children as ReactNode).flatMap(
            elements,
        ),
    ];
}

function render() {
    cursor = 0;
    return elements(
        CommitPastelGiversDialog({
            commit: { id: 'commit' },
            count: 5,
            children: <button type="button">5</button>,
        }),
    );
}

function giver(id: string) {
    return { id, name: id, handle: id, avatar_url: '', pasteis: 1 };
}

function page(ids: string[], next: string | null) {
    return new Response(
        JSON.stringify({ data: ids.map(giver), next_cursor: next }),
    );
}

test('ignores a page that was still loading when the dialog closed', async () => {
    state = [];
    const pending: Array<(response: Response) => void> = [];
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
        () =>
            new Promise<Response>((resolve) => {
                pending.push(resolve);
            }),
    );
    const settle = async (index: number, response: Response) => {
        pending[index](response);
        await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const openChange = (open: boolean) =>
        (render()[0].props.onOpenChange as (open: boolean) => void)(open);
    const listed = () =>
        render()
            .filter(
                (element) =>
                    element.type === 'li' && !element.props['aria-hidden'],
            )
            // Children.toArray prefixes keys, so `.0:$ana` is the row keyed `ana`.
            .map((element) => String(element.key).replace(/^.*\$/u, ''));

    try {
        openChange(true);
        await settle(0, page(['ana', 'bea'], 'second'));

        const showMore = render().find(
            (element) => element.props.children === 'Show more',
        )!;
        (showMore.props.onClick as () => void)();

        openChange(false);
        openChange(true);
        await settle(1, page(['cris'], null));

        assert.deepEqual(listed(), []);
        assert.ok(
            render().some(
                (element) => element.props.children === 'Loading pastéis…',
            ),
        );

        await settle(2, page(['cris', 'ana', 'bea'], null));

        assert.deepEqual(listed(), ['cris', 'ana', 'bea']);
        assert.equal(
            render().some(
                (element) => element.props.children === 'Loading pastéis…',
            ),
            false,
        );
    } finally {
        fetch.mockRestore();
    }
});
