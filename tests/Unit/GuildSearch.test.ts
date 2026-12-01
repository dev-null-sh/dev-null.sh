import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guildSearchTerm } from '../../resources/js/lib/guild-search.ts';

await test('looks guilds up by the trimmed, lowercased term', () => {
    assert.equal(guildSearchTerm('  RUST ', true), 'rust');
    assert.equal(guildSearchTerm('php folks', true), 'php folks');
});

await test('ignores a leading #', () => {
    assert.equal(guildSearchTerm(' #rust ', true), 'rust');
    assert.equal(guildSearchTerm('#', true), '');
});

await test('finds no guilds for guests, users without guilds or developer searches', () => {
    assert.equal(guildSearchTerm('php', false), '');
    assert.equal(guildSearchTerm('@php', true), '');
    assert.equal(guildSearchTerm('', true), '');
});
