<?php

declare(strict_types=1);

namespace Barefoot;

/**
 * The index of a `.filter().map()` row: counts the rows the filter keeps
 * (`BarefootJS::row_counter`). A template binds this object once, before the
 * loop, and asks it for the next index in each kept row, because a loop row
 * cannot update a plain value bound outside it.
 */
final class RowCounter
{
    private int $count = 0;

    /** The index of the row being rendered; the next call returns the next index. */
    public function next(): int
    {
        return $this->count++;
    }
}
