import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restoreFocus } from '../../resources/js/lib/focus.ts';

/**
 * A stand-in for an element: a control on the page that takes focus unless told otherwise, as one disabled, hidden by
 * `display` or `visibility`, or inert does not.
 */
function element({
    isConnected = true,
    takesFocus = true,
    inHiddenPart = false,
    tabIndex = 0,
    tabindexAttribute = false,
} = {}) {
    const attributes = new Set(tabindexAttribute ? ['tabindex'] : []);
    const node = {
        isConnected,
        ownerDocument: {
            body: null as unknown,
            activeElement: null as unknown,
        },
        tabIndex,
        focusCalls: [] as unknown[],
        blur: () => {},
        focus: (options?: unknown) => {
            node.focusCalls.push(options);

            if (takesFocus) {
                node.ownerDocument.activeElement = node;
            }
        },
        closest: (selector: string) =>
            selector === '[aria-hidden="true"]' && inHiddenPart ? {} : null,
        hasAttribute: (name: string) => attributes.has(name),
        setAttribute: (name: string) => attributes.add(name),
        removeAttribute: (name: string) => attributes.delete(name),
        addEventListener: (type: string, listener: () => void) => {
            if (type === 'blur') {
                node.blur = listener;
            }
        },
        attributes,
    };

    return node;
}

const restore = (...candidates: (ReturnType<typeof element> | null)[]) =>
    restoreFocus(candidates as unknown as HTMLElement[]);

void test('focuses the first candidate, without scrolling the page', () => {
    const first = element();
    const second = element();

    restore(null, first, second);

    assert.deepEqual(first.focusCalls, [{ preventScroll: true }]);
    assert.deepEqual(second.focusCalls, []);
});

void test('passes over what left the page or sits in a part hidden from assistive technology', () => {
    const gone = element({ isConnected: false });
    const behindDialog = element({ inHiddenPart: true });
    const fallback = element();

    restore(gone, behindDialog, fallback);

    assert.deepEqual(gone.focusCalls, []);
    assert.deepEqual(behindDialog.focusCalls, []);
    assert.equal(fallback.focusCalls.length, 1);
});

void test('tries the next candidate when one takes no focus, as a disabled, hidden or inert one', () => {
    const disabled = element({ takesFocus: false });
    const fallback = element();

    restore(disabled, fallback);

    assert.equal(disabled.focusCalls.length, 1);
    assert.equal(fallback.ownerDocument.activeElement, fallback);
});

void test('passes over the page body, where focus sits when nothing had it', () => {
    const body = element({ tabIndex: -1 });
    body.ownerDocument.body = body;
    const main = element({ tabIndex: -1 });

    restore(body, main);

    assert.deepEqual(body.focusCalls, []);
    assert.equal(main.focusCalls.length, 1);
});

void test('lets a wrapper that is no control take focus once, until focus leaves it', () => {
    const wrapper = element({ tabIndex: -1 });

    restore(wrapper);

    assert.equal(wrapper.focusCalls.length, 1);
    assert.equal(wrapper.attributes.has('tabindex'), true);
    wrapper.blur();
    assert.equal(wrapper.attributes.has('tabindex'), false);
});

void test('takes the tabindex back from a wrapper that took no focus', () => {
    const hiddenWrapper = element({ tabIndex: -1, takesFocus: false });
    const fallback = element();

    restore(hiddenWrapper, fallback);

    assert.equal(hiddenWrapper.attributes.has('tabindex'), false);
    assert.equal(fallback.focusCalls.length, 1);
});

void test('leaves the tabindex of something focusable by script as it is', () => {
    const link = element({ tabIndex: -1, tabindexAttribute: true });

    restore(link);
    link.blur();

    assert.equal(link.focusCalls.length, 1);
    assert.equal(link.attributes.has('tabindex'), true);
});

void test('does nothing when no candidate is left', () => {
    assert.doesNotThrow(() => restore(null, element({ isConnected: false })));
    assert.doesNotThrow(() => restore());
});
