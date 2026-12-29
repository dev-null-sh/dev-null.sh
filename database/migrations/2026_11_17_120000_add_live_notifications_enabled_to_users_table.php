<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Whether the user hears about people they follow going live at all. Every follow still keeps its own switch,
     * which only applies while this is on. Both switches start on, matching remote notification sounds, where only
     * an explicit "off" silences them.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->boolean('live_notifications_enabled')->default(true)->after('remotes_enabled');
        });
    }
};
