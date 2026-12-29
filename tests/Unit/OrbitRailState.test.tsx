import assert from 'node:assert/strict';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import type { LiveStream } from '../../resources/js/types';
import { find, hookHarness } from './HookHarness';

type Person = {
    user: { id: string; name: string; lane: number };
    live: LiveStream | null;
};
type Slot = { focus: () => void; focused: number };

const harness = hookHarness();
let people: Person[];
let canHover: boolean;
let activeElement: unknown;

vi.doMock('react', async () => ({
    ...(await vi.importActual('react')),
    ...harness.react,
}));
vi.doMock('@inertiajs/react', () => ({
    Link: () => null,
    usePage: () => ({
        url: '/log',
        props: {
            auth: { user: { id: 'me', name: 'Me', lane: 0 } },
            liveFollowing: people,
        },
    }),
}));
vi.doMock('@/hooks/use-live-stream', () => ({
    useListedLiveStreams: () => people,
    useLiveStream: () => null,
}));
vi.doMock('@/routes/user', () => ({ show: () => '/user' }));
vi.doMock('@/components/go-live-dialog', () => ({
    endStream: () => {},
    GoLiveDialog: () => null,
}));
vi.doMock('@/components/live-stream-card', () => ({
    LiveStreamSheet: () => null,
    LiveAvatarMarker: () => null,
}));
vi.doMock('@/components/live/live-preview-card', () => ({
    LivePreviewCard: () => null,
}));
vi.doMock('@/components/orbit-rail/orbit-rail-item', () => ({
    OrbitRailItem: () => null,
}));
vi.doMock('@/components/orbit-rail/orbit-rail-you', () => ({
    OrbitRailYou: () => null,
}));

const { OrbitRail } =
    await import('../../resources/js/components/orbit-rail/orbit-rail');

const stream = (url: string): LiveStream => ({
    url,
    thumbnail_url: `${url}/thumbnail.jpg`,
    platform: 'twitch',
    embed: null,
    ends_at: null,
});

const person = (id: string): Person => ({
    user: { id, name: id, lane: 1 },
    live: stream(`https://twitch.tv/${id}`),
});

/** Renders the rail as the page would, twice, so a state change made during render shows as React would show it. */
function render(): ReactNode {
    const rail = harness.render(OrbitRail, {}) as ReactElement<
        Record<string, unknown>
    >;
    const type = rail.type as (props: Record<string, unknown>) => ReactNode;
    void harness.render(type, rail.props);

    return harness.render(type, rail.props);
}

const byTest = (tree: ReactNode, name: string) =>
    find(tree, (props) => props['data-test'] === name);
const ring = (tree: ReactNode, id: string) =>
    find(
        tree,
        (props) => (props.user as { id?: string } | undefined)?.id === id,
    );
/** The function an element was given as `name`, such as its event handler. */
function handler(
    element: ReactElement<Record<string, unknown>> | null,
    name: string,
): (...args: unknown[]) => void {
    const callback = element?.props[name];
    assert.ok(typeof callback === 'function');

    return callback as (...args: unknown[]) => void;
}

const press = (tree: ReactNode, id: string) =>
    handler(ring(tree, id), 'onClick')();

const openCard = (tree: ReactNode) =>
    find(tree, (props) => 'focusRequest' in props);
const sheet = (tree: ReactNode) =>
    find(tree, (props) => typeof props.title === 'string');

function slot(): Slot {
    const element = {
        focused: 0,
        isConnected: true,
        ownerDocument: { activeElement: null as unknown },
        tabIndex: 0,
        focus: () => {
            element.focused++;
            element.ownerDocument.activeElement = element;
        },
        hasAttribute: () => false,
        getBoundingClientRect: () => ({ left: 0, width: 56 }),
        closest: () => null,
    };

    return element;
}

/** Hangs a fake element on each ring, as React would on mount. */
function mountRings(tree: ReactNode): Record<string, Slot> {
    return Object.fromEntries(
        people.map(({ user }) => {
            const element = slot();
            handler(ring(tree, user.id), 'ref')(element);

            return [user.id, element];
        }),
    );
}

function holdFocusInCard(tree: ReactNode, focused: boolean): void {
    const control = {};
    activeElement = focused ? control : null;
    const content = byTest(tree, 'orbit-rail-card')?.props.ref as
        | { current: unknown }
        | undefined;
    assert.ok(content);
    content.current = {
        contains: (element: unknown) => element === control,
    };
}

const mouse = { pointerType: 'mouse' };

/** A plain click on a link, followed in place. */
const click = {
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
};

function closeAutoFocus(tree: ReactNode): void {
    handler(
        byTest(tree, 'orbit-rail-card'),
        'onCloseAutoFocus',
    )({ preventDefault: () => {} });
}

beforeEach(() => {
    vi.useFakeTimers();
    people = [person('ada'), person('bo')];
    canHover = true;
    activeElement = null;
    vi.stubGlobal('window', {
        innerWidth: 1024,
        matchMedia: () => ({ matches: canHover }),
    });
    vi.stubGlobal('document', {
        get activeElement() {
            return activeElement;
        },
    });
    vi.stubGlobal('Node', class {});
});

afterEach(() => {
    harness.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

test('a pinned card holding keyboard focus hands it to the card that takes it over', () => {
    let tree = render();
    mountRings(tree);
    press(tree, 'ada');
    tree = render();
    holdFocusInCard(tree, true);

    handler(ring(tree, 'bo'), 'onPointerEnter')(mouse);
    tree = render();

    assert.equal(openCard(tree)?.key, 'bo');
    assert.equal(openCard(tree)?.props.focusRequest, 2);
});

test('a card swapped on hover alone leaves keyboard focus where it is', () => {
    let tree = render();
    mountRings(tree);
    press(tree, 'ada');
    tree = render();
    holdFocusInCard(tree, false);

    handler(ring(tree, 'bo'), 'onPointerEnter')(mouse);
    tree = render();

    assert.equal(openCard(tree)?.key, 'bo');
    assert.equal(openCard(tree)?.props.focusRequest, null);
});

test('focus goes back to the ring when the card holding it closes because the stream ended', () => {
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    people = [{ ...people[0], live: null }, people[1]];
    handler(openCard(tree), 'onRemove')(true);
    tree = render();
    closeAutoFocus(tree);

    assert.equal(openCard(tree), null);
    assert.equal(rings.ada.focused, 1);
});

test('a card closing without focus in it, or by a click outside, leaves focus be', () => {
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    handler(
        byTest(tree, 'orbit-rail-card'),
        'onInteractOutside',
    )({ target: new Node(), preventDefault: () => {} });
    handler(openCard(tree), 'onRemove')(true);
    closeAutoFocus(tree);

    handler(openCard(tree), 'onRemove')(false);
    closeAutoFocus(tree);

    assert.equal(rings.ada.focused, 0);
});

test('a card left for a profile hands focus back to no ring', () => {
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    const card = openCard(tree)?.props.children as ReactElement<{
        actions: ReactNode;
    }>;
    handler(
        find(
            card.props.actions,
            (props) => props['data-test'] === 'orbit-rail-profile',
        ),
        'onClick',
    )(click);
    handler(openCard(tree), 'onRemove')(true);
    tree = render();
    closeAutoFocus(tree);

    assert.equal(openCard(tree), null);
    assert.equal(rings.ada.focused, 0);

    // The next card closed with focus in it hands focus back again.
    press(tree, 'bo');
    tree = render();
    people = [people[0], { ...people[1], live: null }];
    handler(openCard(tree), 'onRemove')(true);
    tree = render();
    closeAutoFocus(tree);
    assert.equal(rings.bo.focused, 1);
});

test('a card or sheet whose profile opened in a new tab hands focus back to its ring, as the page stays', () => {
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    const card = openCard(tree)?.props.children as ReactElement<{
        actions: ReactNode;
    }>;
    handler(
        find(
            card.props.actions,
            (props) => props['data-test'] === 'orbit-rail-profile',
        ),
        'onClick',
    )({ ...click, ctrlKey: true });
    handler(openCard(tree), 'onRemove')(true);
    tree = render();
    closeAutoFocus(tree);
    assert.equal(rings.ada.focused, 1);

    canHover = false;
    press(tree, 'bo');
    tree = render();
    const sheetCard = sheet(tree)?.props.children as ReactElement<{
        actions: ReactNode;
    }>;
    handler(
        find(
            sheetCard.props.actions,
            (props) => props['data-test'] === 'orbit-rail-profile',
        ),
        'onClick',
    )({ ...click, shiftKey: true });
    tree = render();
    assert.equal(sheet(tree)?.props.open, false);
    assert.deepEqual(handler(sheet(tree), 'returnFocus')(), [rings.bo]);
});

test('Escape hands focus back to the ring only from a card holding it', () => {
    let tree = render();
    const rings = mountRings(tree);
    const escape = (focusInCard: boolean) => {
        tree = render();
        holdFocusInCard(tree, focusInCard);
        handler(byTest(tree, 'orbit-rail-card'), 'onEscapeKeyDown')({});
        handler(openCard(tree), 'onRemove')(focusInCard);
        closeAutoFocus(tree);
    };

    // Opened by hovering, with focus left elsewhere on the page, such as in the composer.
    handler(ring(tree, 'ada'), 'onPointerEnter')(mouse);
    vi.runAllTimers();
    escape(false);
    assert.equal(rings.ada.focused, 0);

    press(tree, 'ada');
    escape(true);
    assert.equal(rings.ada.focused, 1);
});

test('a sheet whose stream ended stays closed when that person goes live again', () => {
    canHover = false;
    let tree = render();
    mountRings(tree);
    press(tree, 'ada');
    tree = render();
    assert.equal(sheet(tree)?.props.open, true);

    people = [{ ...people[0], live: null }, people[1]];
    tree = render();
    assert.equal(sheet(tree)?.props.open, false);

    people = [person('ada'), people[1]];
    tree = render();
    assert.equal(sheet(tree)?.props.open, false);
});

test('caps the card to the room below the rail', () => {
    let tree = render();
    mountRings(tree);
    press(tree, 'ada');
    tree = render();

    assert.match(
        byTest(tree, 'orbit-rail-card')?.props.className as string,
        /max-h-\(--radix-popover-content-available-height\)/,
    );
});

test('a sheet hands focus back to its slot when it closes, as when its stream ends', () => {
    canHover = false;
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    people = [{ ...people[0], live: null }, people[1]];
    tree = render();

    assert.equal(sheet(tree)?.props.open, false);
    assert.deepEqual(handler(sheet(tree), 'returnFocus')(), [rings.ada]);
});

test('a sheet left for a profile hands focus to no slot, and the next one closed does again', () => {
    canHover = false;
    let tree = render();
    const rings = mountRings(tree);
    press(tree, 'ada');
    tree = render();

    const card = sheet(tree)?.props.children as ReactElement<{
        actions: ReactNode;
    }>;
    handler(
        find(
            card.props.actions,
            (props) => props['data-test'] === 'orbit-rail-profile',
        ),
        'onClick',
    )(click);
    tree = render();

    assert.equal(sheet(tree)?.props.open, false);
    assert.deepEqual(handler(sheet(tree), 'returnFocus')(), []);

    press(tree, 'bo');
    tree = render();
    handler(sheet(tree), 'onOpenChange')(false);
    tree = render();
    assert.deepEqual(handler(sheet(tree), 'returnFocus')(), [rings.bo]);
});

test('the go live dialog hands focus back to the You slot', () => {
    let tree = render();
    const you = slot();
    handler(ring(tree, 'me'), 'ref')(you);
    press(tree, 'me');
    tree = render();

    const dialog = find(
        tree,
        (props) => 'returnFocus' in props && !('title' in props),
    );
    assert.equal(dialog?.props.open, true);
    assert.deepEqual(handler(dialog, 'returnFocus')(), [you]);
});

test('a sheet closing because its stream ended keeps showing that stream while it slides out', () => {
    canHover = false;
    let tree = render();
    mountRings(tree);
    press(tree, 'ada');
    tree = render();
    const shown = people[0].live;

    people = [{ ...people[0], live: null }, people[1]];
    tree = render();

    assert.equal(sheet(tree)?.props.open, false);
    assert.equal(
        (sheet(tree)?.props.children as ReactElement<{ stream: unknown }>)
            ?.props.stream,
        shown,
    );
});
