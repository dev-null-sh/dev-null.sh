/// <reference types="node" />
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { usePlayingStream } from '../../resources/js/components/live/stream-player';

function container(): Element {
    const node = {
        nodeType: 1,
        nodeName: 'DIV',
        tagName: 'DIV',
        addEventListener: () => {},
        removeEventListener: () => {},
    };

    return {
        ...node,
        ownerDocument: {
            ...node,
            defaultView: {
                document: { activeElement: null },
                HTMLIFrameElement: class {},
            },
        },
    } as unknown as Element;
}

let isPlaying = false;
let setPlaying: (isPlaying: boolean) => void = () => {};
let heard: boolean[] = [];
let root: ReturnType<typeof createRoot>;
const seePlayer = (player: [boolean, (isPlaying: boolean) => void]) => {
    [isPlaying, setPlaying] = player;
};

function Player({ url, title }: { url: string; title: string }) {
    const stream = { url, title };

    seePlayer(usePlayingStream(stream, (playing) => heard.push(playing)));

    return null;
}

beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    root = createRoot(container());
    heard = [];
});

afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
});

test('a playing stream that moves to another URL stops, and says so, so a pinned card lets go', () => {
    act(() => root.render(<Player url="https://twitch.tv/a" title="A" />));
    act(() => setPlaying(true));
    act(() => root.render(<Player url="https://twitch.tv/b" title="A" />));

    assert.equal(isPlaying, false);
    assert.deepEqual(heard, [true, false]);

    // Coming back to the first URL does not start it again on its own.
    act(() => root.render(<Player url="https://twitch.tv/a" title="A" />));

    assert.equal(isPlaying, false);
    assert.deepEqual(heard, [true, false]);
});

test('a playing stream keeps playing when only its details change', () => {
    act(() => root.render(<Player url="https://twitch.tv/a" title="A" />));
    act(() => setPlaying(true));
    act(() => root.render(<Player url="https://twitch.tv/a" title="B" />));

    assert.equal(isPlaying, true);
    assert.deepEqual(heard, [true]);
});

test('a stream that was never played says nothing when its URL changes', () => {
    act(() => root.render(<Player url="https://twitch.tv/a" title="A" />));
    act(() => root.render(<Player url="https://twitch.tv/b" title="A" />));

    assert.equal(isPlaying, false);
    assert.deepEqual(heard, []);
});
