<?php

declare(strict_types=1);

use App\Services\ImageReferences;

it('turns image references in prose into segments', function (): void {
    expect(resolve(ImageReferences::class)->highlight('Coffee !(1)[Woke up to Coffee], code !(2)[], done !(3)[].'))->toBe([
        ['type' => 'text', 'text' => 'Coffee '],
        ['type' => 'image', 'index' => 1, 'alt' => 'Woke up to Coffee'],
        ['type' => 'text', 'text' => ', code '],
        ['type' => 'image', 'index' => 2, 'alt' => null],
        ['type' => 'text', 'text' => ', done '],
        ['type' => 'image', 'index' => 3, 'alt' => null],
        ['type' => 'text', 'text' => '.'],
    ]);
});

it('trims whitespace-only alt text away', function (): void {
    expect(resolve(ImageReferences::class)->split('  !(1)[   ]  '))->toBe([
        ['type' => 'text', 'text' => '  '],
        ['type' => 'image', 'index' => 1, 'alt' => null],
        ['type' => 'text', 'text' => '  '],
    ]);
});

it('leaves references past the attachment limit as text', function (): void {
    expect(resolve(ImageReferences::class)->split('before !(4)[later] after'))->toBe([
        ['type' => 'text', 'text' => 'before '],
        ['type' => 'text', 'text' => '!(4)[later]'],
        ['type' => 'text', 'text' => ' after'],
    ]);
});

it('leaves references in code as code', function (): void {
    $imageReferences = resolve(ImageReferences::class);

    expect($imageReferences->highlight('write `!(1)[alt]` here'))->toBe([
        ['type' => 'text', 'text' => 'write '],
        ['type' => 'code', 'code' => '!(1)[alt]'],
        ['type' => 'text', 'text' => ' here'],
    ]);
    expect($imageReferences->highlight("```\n!(1)[alt]\n```"))->toBe([
        [
            'type' => 'block',
            'language' => null,
            'filename' => null,
            'html' => '!(1)[alt]',
        ],
    ]);
});

it('keeps a body with no references as one text segment', function (): void {
    expect(resolve(ImageReferences::class)->highlight('plain text'))->toBe([
        ['type' => 'text', 'text' => 'plain text'],
    ]);
});

it('drops references without doubling the spaces around them', function (): void {
    expect(resolve(ImageReferences::class)->withoutReferences('One !(1)[] two !(2)[] three'))->toBe('One two three');
});

it('finds the first image and the spaces around it', function (): void {
    expect(resolve(ImageReferences::class)->references('One !(1)[] two'))->toBe([
        [
            'offset' => 4,
            'index' => 1,
            'alt' => null,
            'spaceBefore' => true,
            'spaceAfter' => true,
        ],
    ]);
});

it('counts characters, not bytes, before an image', function (): void {
    $images = resolve(ImageReferences::class);

    expect($images->split('Olá 🚀 !(1)[one] fim'))->toBe([
        ['type' => 'text', 'text' => 'Olá 🚀 '],
        ['type' => 'image', 'index' => 1, 'alt' => 'one'],
        ['type' => 'text', 'text' => ' fim'],
    ]);
    expect($images->withoutReferences('Olá 🚀 !(1)[one] fim'))->toBe('Olá 🚀 fim');
    expect($images->references('Olá 🚀 !(1)[one] fim')[0]['offset'])->toBe(6);
});

it('round-trips brackets, backslashes, backticks and line breaks in alt text', function (): void {
    $images = resolve(ImageReferences::class);
    $alt = "a]b\\c`d\ne 🚀";
    $token = $images->token(1, $alt);

    expect($token)->toBe('!(1)[a\]b\\\\c\\bd\ne 🚀]');
    expect($images->split($token))->toBe([
        ['type' => 'image', 'index' => 1, 'alt' => $alt],
    ]);
    expect($images->references('before '.$token.' after'))->toBe([
        ['offset' => 7, 'index' => 1, 'alt' => $alt, 'spaceBefore' => true, 'spaceAfter' => true],
    ]);
    expect($images->split($images->token(2, 'literal \\n, not a break')))->toBe([
        ['type' => 'image', 'index' => 2, 'alt' => 'literal \\n, not a break'],
    ]);
});

it('preserves caption "0" in reference metadata', function (): void {
    $images = resolve(ImageReferences::class);

    expect($images->references('!(1)[0]'))->toBe([
        ['offset' => 0, 'index' => 1, 'alt' => '0', 'spaceBefore' => false, 'spaceAfter' => false],
    ]);
    expect($images->references('!(1)[   ]'))->toBe([
        ['offset' => 0, 'index' => 1, 'alt' => null, 'spaceBefore' => false, 'spaceAfter' => false],
    ]);
});

it('leaves the old image syntax as text', function (): void {
    expect(resolve(ImageReferences::class)->highlight('old ![alt](1)'))->toBe([
        ['type' => 'text', 'text' => 'old ![alt](1)'],
    ]);
});

it('finds every image where the words are left after removing them', function (): void {
    $images = resolve(ImageReferences::class);

    expect($images->references('One !(1)[a] two !(2)[b] three'))->toBe([
        ['offset' => 4, 'index' => 1, 'alt' => 'a', 'spaceBefore' => true, 'spaceAfter' => true],
        ['offset' => 8, 'index' => 2, 'alt' => 'b', 'spaceBefore' => true, 'spaceAfter' => true],
    ]);
    expect($images->references('write `!(1)[alt]` then !(2)[real]'))->toBe([
        ['offset' => 23, 'index' => 2, 'alt' => 'real', 'spaceBefore' => true, 'spaceAfter' => false],
    ]);
});
