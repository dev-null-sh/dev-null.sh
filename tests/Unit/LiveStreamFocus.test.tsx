import assert from 'node:assert/strict';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import type { LiveStream } from '../../resources/js/types';
import { find, hookHarness } from './HookHarness';

type Props = Record<string, unknown>;

const harness = hookHarness();
let live: LiveStream | null;
let canHover: boolean;
let activeElement: unknown;

vi.doMock('react', async () => ({
    ...(await vi.importActual('react')),
    ...harness.react,
}));
vi.doMock('@inertiajs/react', () => ({
    Link: () => null,
    Form: () => null,
    router: {},
}));
vi.doMock('@/hooks/use-live-stream', () => ({ useLiveStream: () => live }));
vi.doMock('@/routes/user', () => ({ show: () => '/user' }));

const { LiveStreamSheet, LiveStreamTrigger } =
    await import('../../resources/js/components/live-stream-card');
const { StreamPlayer } =
    await import('../../resources/js/components/live/stream-player');
const { GoLiveDialog } =
    await import('../../resources/js/components/go-live-dialog');
const { ProfileLiveButton } =
    await import('../../resources/js/components/profile-live-button');

const stream: LiveStream = {
    url: 'https://twitch.tv/ada',
    thumbnail_url: 'https://twitch.tv/ada/thumbnail.jpg',
    platform: 'twitch',
    embed: null,
    ends_at: null,
};
const user = {
    id: 'ada',
    name: 'Ada',
    handle: 'ada',
    avatar_url: null,
    live: stream,
    lane: 1,
} as const;

/** A stand-in for a DOM element that counts its focus calls. */
function element(extra: Props = {}) {
    const node = {
        focused: 0,
        focus: () => {
            node.focused++;
        },
        ...extra,
    };

    return node;
}

function handler(
    node: ReactElement<Props> | null,
    name: string,
): (...args: unknown[]) => unknown {
    const callback = node?.props[name];
    assert.ok(typeof callback === 'function', `no ${name}`);

    return callback as (...args: unknown[]) => unknown;
}

const byTest = (tree: ReactNode, name: string) =>
    find(tree, (props) => props['data-test'] === name);

/** Runs the trigger twice, so a state change made during render shows as React would show it. */
function renderTrigger(): ReactNode {
    const props = { user, children: null };
    void harness.render(LiveStreamTrigger, props);

    return harness.render(LiveStreamTrigger, props);
}

const triggerSheet = (tree: ReactNode) =>
    find(tree, (props) => props.title === 'Ada is live');

/** Taps the trigger on a touch screen, over `target`. */
function tap(tree: ReactNode): void {
    handler(
        find(tree, (props) => 'onClickCapture' in props),
        'onClickCapture',
    )({ preventDefault: () => {}, stopPropagation: () => {} });
}

/** Hangs the wrapped control on the trigger's anchor, as React would on mount. */
function mountAnchor(tree: ReactNode, control: unknown): void {
    const anchor = find(tree, (props) => 'onClickCapture' in props)?.props
        .ref as { current: unknown } | undefined;
    assert.ok(anchor);
    anchor.current = { querySelector: () => control };
}

beforeEach(() => {
    live = stream;
    canHover = false;
    activeElement = null;
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: canHover }),
    });
    vi.stubGlobal('document', {
        get activeElement() {
            return activeElement;
        },
    });
});

afterEach(() => {
    harness.unmount();
    vi.unstubAllGlobals();
});

test('a sheet moves focus onto itself as it opens, not onto its first control', () => {
    const tree = harness.render(LiveStreamSheet, {
        title: 'Ada is live',
        open: true,
        onOpenChange: () => {},
        returnFocus: () => null,
        children: null,
    });
    const content = byTest(tree, 'live-stream-sheet');
    const sheet = element();
    assert.ok(content);
    (content.props.ref as { current: unknown }).current = sheet;
    let prevented = false;

    handler(
        content,
        'onOpenAutoFocus',
    )({
        preventDefault: () => {
            prevented = true;
        },
    });

    assert.equal(prevented, true);
    assert.equal(sheet.focused, 1);
});

test('a sheet hands focus to what its caller names when it closes', () => {
    const slot = element();
    const tree = harness.render(LiveStreamSheet, {
        title: 'Ada is live',
        open: false,
        onOpenChange: () => {},
        returnFocus: () => slot as unknown as HTMLElement,
        children: null,
    });
    let prevented = false;

    handler(
        byTest(tree, 'live-stream-sheet'),
        'onCloseAutoFocus',
    )({
        preventDefault: () => {
            prevented = true;
        },
    });

    assert.equal(prevented, true);
    assert.equal(slot.focused, 1);
});

test('a sheet whose stream ended closes, hands focus back, and stays closed when they go live again', () => {
    let tree = renderTrigger();
    tap(tree);
    tree = renderTrigger();
    assert.equal(triggerSheet(tree)?.props.open, true);

    live = null;
    tree = renderTrigger();
    const control = element();
    mountAnchor(tree, control);
    assert.equal(triggerSheet(tree)?.props.open, false);
    assert.equal(handler(triggerSheet(tree), 'returnFocus')(), control);

    live = stream;
    tree = renderTrigger();
    assert.equal(triggerSheet(tree)?.props.open, false);
});

test('a sheet left for the profile hands focus to nothing, and the next close does again', () => {
    let tree = renderTrigger();
    const control = element();
    mountAnchor(tree, control);
    tap(tree);
    tree = renderTrigger();

    handler(
        find(tree, (props) => props.children === 'Open profile'),
        'onClick',
    )();
    tree = renderTrigger();

    assert.equal(triggerSheet(tree)?.props.open, false);
    assert.equal(handler(triggerSheet(tree), 'returnFocus')(), null);
    assert.equal(handler(triggerSheet(tree), 'returnFocus')(), control);
});

test('caps the hover card to the room on the side it opens', () => {
    const tree = renderTrigger();

    assert.match(
        find(tree, (props) => props.align === 'start')?.props
            .className as string,
        /max-h-\(--radix-popover-content-available-height\).*overflow-y-auto/,
    );
});

function renderPlayer(isPlaying: boolean): ReactNode {
    return harness.render(StreamPlayer, {
        user,
        stream: {
            ...stream,
            embed: { src: 'https://player.twitch.tv/?channel=ada' },
        } as LiveStream,
        isPlaying,
        onPlayingChange: () => {},
    });
}

test('play pressed from the keyboard hands focus to the player that replaces the button', () => {
    const button = element();
    activeElement = button;
    handler(
        byTest(renderPlayer(false), 'stream-play'),
        'onClick',
    )({
        currentTarget: button,
    });

    const player = element();
    handler(byTest(renderPlayer(true), 'stream-player'), 'ref')(player);

    assert.equal(player.focused, 1);
});

test('play clicked without focus on the button leaves focus be', () => {
    const button = element();
    handler(
        byTest(renderPlayer(false), 'stream-play'),
        'onClick',
    )({
        currentTarget: button,
    });

    const player = element();
    handler(byTest(renderPlayer(true), 'stream-player'), 'ref')(player);

    assert.equal(player.focused, 0);
});

test('a sheet closing because its stream ended keeps showing that stream while it slides out', () => {
    let tree = renderTrigger();
    tap(tree);
    tree = renderTrigger();

    live = null;
    tree = renderTrigger();

    assert.equal(triggerSheet(tree)?.props.open, false);
    assert.equal(
        find(
            triggerSheet(tree)?.props.children as ReactNode,
            (props) => props.canPlay === true,
        )?.props.stream,
        stream,
    );
});

test('the go live dialog hands focus to what its caller names when it closes', () => {
    const opener = element();
    const tree = harness.render(GoLiveDialog, {
        open: false,
        onOpenChange: () => {},
        returnFocus: () => opener as unknown as HTMLElement,
    });
    let prevented = false;

    handler(
        byTest(tree, 'go-live-dialog'),
        'onCloseAutoFocus',
    )({
        preventDefault: () => {
            prevented = true;
        },
    });

    assert.equal(prevented, true);
    assert.equal(opener.focused, 1);
});

test('going live from your profile hands focus back to the profile button', () => {
    live = null;
    const tree = harness.render(ProfileLiveButton, {
        user: { id: 'me', live: null },
    });
    const goLive = byTest(tree, 'go-live');
    const button = element();
    assert.ok(goLive);
    (goLive.props.ref as { current: unknown }).current = button;

    assert.equal(
        handler(
            find(tree, (props) => 'returnFocus' in props),
            'returnFocus',
        )(),
        button,
    );
});

test('someone who has not streamed gets a bare wrapper, with no popover or sheet behind it', () => {
    live = null;
    const tree = renderTrigger();

    assert.equal(
        find(tree, (props) => 'onClickCapture' in props),
        null,
    );
    assert.equal(triggerSheet(tree), null);
});
