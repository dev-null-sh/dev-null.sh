<?php

declare(strict_types=1);

use App\Contracts\Services\GitHubProvider;
use App\Models\Profile;
use App\Services\OpenGraphCanvas;

it('keeps the PHP heap needed to render a preview below 16 MiB', function (): void {
    $github = resolve(GitHubProvider::class);
    gc_collect_cycles();
    memory_reset_peak_usage();
    $before = memory_get_usage();

    $canvas = new OpenGraphCanvas($github);
    $canvas->rail(90, OpenGraphCanvas::PRIMARY);
    $canvas->text('A preview', 'Geist-SemiBold', 36, 184, 100, OpenGraphCanvas::INK);
    $canvas->footer();
    $canvas->png();

    expect(memory_get_peak_usage() - $before)->toBeLessThan(16 * 1024 * 1024);
});

it('draws the same lettering and node across a strip boundary as inside a strip', function (): void {
    $canvas = resolve(OpenGraphCanvas::class);

    foreach ([90, 315] as $y) {
        $canvas->node($y, OpenGraphCanvas::PRIMARY);
        $canvas->text('Ág', 'Geist-SemiBold', 36, 184, $y + 10, OpenGraphCanvas::INK);
    }

    $image = imagecreatefromstring($canvas->png());
    expect($image)->toBeInstanceOf(GdImage::class);

    $crop = static function (int $y) use ($image): string {
        $area = imagecrop($image, ['x' => 80, 'y' => $y - 40, 'width' => 200, 'height' => 80]);
        ob_start();
        imagepng($area);

        return (string) ob_get_clean();
    };

    expect(imagecolorat($image, OpenGraphCanvas::RAIL_X, 90))->toBe(OpenGraphCanvas::PRIMARY)
        ->and($crop(90))->toBe($crop(315));
});

it('draws both halves of a round avatar with a single download', function (): void {
    $this->mock(GitHubProvider::class)->shouldReceive('avatar')->once()->andReturn(fakeAvatar());

    $canvas = resolve(OpenGraphCanvas::class);
    $canvas->avatar(Profile::factory()->make(), 100, 50, 80, OpenGraphCanvas::PRIMARY);

    $image = imagecreatefromstring($canvas->png());

    expect($image)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($image, 140, 89))->toBe(0xFF0000)
        ->and(imagecolorat($image, 140, 90))->toBe(0xFF0000)
        ->and(imagecolorat($image, 100, 50))->toBe(imagecolorat($image, 0, 0));
});
