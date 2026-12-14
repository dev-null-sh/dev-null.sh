/// <reference types="node" />
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { useListedLiveStreams } from '../../resources/js/hooks/use-live-stream';
import { connectRealtime } from '../../resources/js/lib/realtime';
import type { LiveStream } from '../../resources/js/types';
import { fakeConnection } from './FakeRealtime';

vi.stubGlobal('window', globalThis);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

type Person = { id: string; live: LiveStream | null };

const stream = (url: string): LiveStream => ({
    url,
    thumbnail_url: `${url}/thumbnail.jpg`,
    platform: 'twitch',
    embed: null,
    ends_at: new Date(Date.now() + 3_600_000).toISOString(),
});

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

let fake: ReturnType<typeof fakeConnection>;
let listed: { id: string; live: string | null }[] = [];

function List({
    people,
    url,
    addsJoining = false,
}: {
    people: Person[];
    url: string;
    addsJoining?: boolean;
}) {
    listed = useListedLiveStreams(people, url, { addsJoining }).map(
        ({ user, live }) => ({
            id: user.id,
            live: live?.url ?? null,
        }),
    );

    return null;
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () =>
        Response.json({ streams: { ines: null } }),
    );
    fake = fakeConnection();
    connectRealtime(fake.connection);
});

afterEach(() => {
    vi.useRealTimers();
    connectRealtime(null);
    vi.unstubAllGlobals();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

test('the live list keeps who it showed while the page is read, and changes on the next page', async () => {
    const root = createRoot(container());
    const ines = { id: 'ines', live: stream('https://twitch.tv/ines') };
    const theo = { id: 'theo', live: stream('https://twitch.tv/theo') };

    act(() => root.render(<List people={[ines]} url="/log/latest" />));
    assert.deepEqual(listed, [{ id: 'ines', live: 'https://twitch.tv/ines' }]);

    // Someone followed going live is heard of, and their stream ending too, while the page is still open.
    act(() => root.render(<List people={[ines, theo]} url="/log/latest" />));
    act(() =>
        fake.joined.get('profiles.ines')?.emit('profile', { live: true }),
    );
    await act(() => vi.advanceTimersByTimeAsync(60));
    act(() => root.render(<List people={[theo]} url="/log/latest" />));
    assert.deepEqual(listed, [{ id: 'ines', live: null }]);

    act(() => root.render(<List people={[theo]} url="/@theo" />));
    assert.deepEqual(listed, [{ id: 'theo', live: 'https://twitch.tv/theo' }]);

    act(() => root.unmount());
});

test('a rail adds whoever goes live at its end, and keeps an ended stream in place until the next page', async () => {
    const root = createRoot(container());
    // Ines was heard ending in the test before, so the rail starts with someone else.
    const rui = { id: 'rui', live: stream('https://twitch.tv/rui') };
    vi.stubGlobal('fetch', async () =>
        Response.json({ streams: { rui: null } }),
    );
    const theo = { id: 'theo', live: stream('https://twitch.tv/theo') };
    const ana = { id: 'ana', live: stream('https://twitch.tv/ana') };
    const render = (people: Person[], url = '/log/latest') =>
        act(() => root.render(<List people={people} url={url} addsJoining />));

    render([rui, theo]);
    assert.deepEqual(
        listed.map(({ id }) => id),
        ['rui', 'theo'],
    );

    // The prop is read again with Ana ending soonest, so the server lists her first: the rail still adds her last.
    render([ana, rui, theo]);
    assert.deepEqual(
        listed.map(({ id }) => id),
        ['rui', 'theo', 'ana'],
    );

    // Rui ends: she stays where she was, without a stream.
    act(() => fake.joined.get('profiles.rui')?.emit('profile', { live: true }));
    await act(() => vi.advanceTimersByTimeAsync(60));
    render([ana, theo]);
    assert.deepEqual(listed, [
        { id: 'rui', live: null },
        { id: 'theo', live: 'https://twitch.tv/theo' },
        { id: 'ana', live: 'https://twitch.tv/ana' },
    ]);

    render([ana, theo], '/log/following');
    assert.deepEqual(
        listed.map(({ id }) => id),
        ['ana', 'theo'],
    );

    act(() => root.unmount());
});
