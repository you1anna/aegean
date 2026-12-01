# Proposal: reject a repeated item

## Why

The list accepts the same item two times. The operator then counts it twice.

## What Changes

- The `add` action refuses an item that the list already holds.
