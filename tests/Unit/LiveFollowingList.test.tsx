/// <reference types="node" />
import assert from 'node:assert/strict';
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import {
    keptLiveHeader,
    useListedLiveStreams,
} from '../../resources/js/hooks/use-live-stream';
import { watchLiveStream } from '../../resources/js/lib/live-streams';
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
const recordListed = (shown: typeof listed) => {
    listed = shown;
};

function List({
    people,
    url,
    addsJoining = false,
}: {
    people: Person[];
    url: string;
    addsJoining?: boolean;
}) {
    const shown = useListedLiveStreams(people, url, { addsJoining }).map(
        ({ user, live }) => ({
            id: user.id,
            live: live?.url ?? null,
        }),
    );
    useEffect(() => recordListed(shown));

    return null;
}

beforeEach(() => {
    // Inertia's router hears its visits on the document.
    vi.stubGlobal('document', new EventTarget());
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

test('a rail holds at most 24, keeping those it shows when someone new displaces the last of them', () => {
    const root = createRoot(container());
    const people = Array.from({ length: 24 }, (_, index) => ({
        id: `full-${index}`,
        live: stream(`https://twitch.tv/full-${index}`),
    }));
    const bea = { id: 'full-bea', live: stream('https://twitch.tv/full-bea') };
    const cai = { id: 'full-cai', live: stream('https://twitch.tv/full-cai') };
    const render = (shown: Person[]) =>
        act(() =>
            root.render(<List people={shown} url="/log/full" addsJoining />),
        );

    render(people.slice(0, 23));
    render([...people.slice(0, 23), bea, cai]);
    assert.deepEqual(
        listed.map(({ id }) => id),
        [...people.slice(0, 23).map(({ id }) => id), 'full-bea'],
    );

    // The server's 24 now end with Cai, who displaced whoever was last: the rail is full, so Cai waits.
    render([...people.slice(0, 23), cai]);
    assert.equal(listed.length, 24);
    assert.equal(listed.at(-1)?.id, 'full-bea');

    act(() => root.unmount());
});

test('a rail adds someone the prop reads as live though this tab last heard them offline', async () => {
    const root = createRoot(container());
    const live: Record<string, LiveStream | null> = {};
    vi.stubGlobal('fetch', async (input: string) => {
        const ids = new URL(input, 'http://localhost').searchParams.getAll(
            'ids[]',
        );

        return Response.json({
            streams: Object.fromEntries(
                ids.map((id) => [id, live[id] ?? null]),
            ),
        });
    });
    const dia = { id: 'dia', live: stream('https://twitch.tv/dia') };
    const eli = { id: 'eli', live: stream('https://twitch.tv/eli') };

    // Eli's preview opened while Eli was offline, and closed again.
    const stop = watchLiveStream('eli');
    act(() => fake.joined.get('profiles.eli')?.join());
    await act(() => vi.advanceTimersByTimeAsync(60));
    stop();

    act(() =>
        root.render(<List people={[dia]} url="/log/fresh" addsJoining />),
    );
    live.eli = eli.live;
    act(() =>
        root.render(<List people={[dia, eli]} url="/log/fresh" addsJoining />),
    );
    await act(() => vi.advanceTimersByTimeAsync(60));

    assert.deepEqual(listed, [
        { id: 'dia', live: 'https://twitch.tv/dia' },
        { id: 'eli', live: 'https://twitch.tv/eli' },
    ]);

    act(() => root.unmount());
});

test('a rail names everyone it keeps when it reads who is live again, so their latest commits are read again too', () => {
    const root = createRoot(container());
    const people = Array.from({ length: 2 }, (_, index) => ({
        id: `kept-${index}`,
        live: stream(`https://twitch.tv/kept-${index}`),
    }));
    const reading = (only: string[]) => {
        const visit = { only, headers: {} as Record<string, string> };
        document.dispatchEvent(
            new CustomEvent('inertia:before', { detail: { visit } }),
        );

        return visit.headers[keptLiveHeader];
    };
    const render = (shown: Person[], addsJoining = true) =>
        act(() =>
            root.render(
                <List
                    people={shown}
                    url="/log/kept"
                    addsJoining={addsJoining}
                />,
            ),
        );

    render(people);
    // The server reads someone new ending sooner in Kept 1's place: the rail still keeps and names Kept 1.
    render([people[0]]);
    assert.equal(reading(['liveFollowing']), 'kept-0,kept-1');
    assert.equal(reading(['commits']), undefined);

    // A list that never adds anyone names nobody: it reads whoever the server sends.
    render(people, false);
    assert.equal(reading(['liveFollowing']), undefined);

    act(() => root.unmount());
    assert.equal(reading(['liveFollowing']), undefined);
});

test('a list opens with at most 24, though the read it is handed carries those another page kept after them', () => {
    const root = createRoot(container());
    const people = Array.from({ length: 25 }, (_, index) => ({
        id: `handed-${index}`,
        live: stream(`https://twitch.tv/handed-${index}`),
    }));

    act(() =>
        root.render(<List people={people} url="/log/handed" addsJoining />),
    );
    assert.deepEqual(
        listed.map(({ id }) => id),
        people.slice(0, 24).map(({ id }) => id),
    );

    act(() => root.unmount());
});

test('a rail shows the latest commit only of those the last read still lists, and again once it lists them', () => {
    const root = createRoot(container());
    type Followed = Person & { latest_commit: { id: string } | null };
    let commits: { id: string; commit: string | null }[] = [];
    const recordCommits = (shown: typeof commits) => {
        commits = shown;
    };
    function Rail({ people }: { people: Followed[] }) {
        const shown = useListedLiveStreams(people, '/log/commits', {
            addsJoining: true,
        }).map(({ user }) => ({
            id: user.id,
            commit: user.latest_commit?.id ?? null,
        }));
        useEffect(() => recordCommits(shown));

        return null;
    }
    const gil = {
        id: 'gil',
        live: stream('https://twitch.tv/gil'),
        latest_commit: { id: 'gil-1' },
    };
    const hal = {
        id: 'hal',
        live: stream('https://twitch.tv/hal'),
        latest_commit: { id: 'hal-1' },
    };
    const render = (people: Followed[]) =>
        act(() => root.render(<Rail people={people} />));

    render([gil, hal]);
    // Hal was unfollowed, muted or blocked: he keeps his place, without what the rail last read he posted.
    render([gil]);
    assert.deepEqual(commits, [
        { id: 'gil', commit: 'gil-1' },
        { id: 'hal', commit: null },
    ]);

    // Followed or unmuted again, the read lists him with his latest commit as it is now.
    render([gil, { ...hal, latest_commit: { id: 'hal-2' } }]);
    assert.deepEqual(commits, [
        { id: 'gil', commit: 'gil-1' },
        { id: 'hal', commit: 'hal-2' },
    ]);

    act(() => root.unmount());
});
