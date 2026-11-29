// How often the stream writer flushes batched deltas. Each flush is one
// mutation plus one query re-run per watching tab. The client's smooth reveal
// spreads each batch over this same window, so both sides read it from here.
export const STREAM_DELTA_FLUSH_INTERVAL_MS = 250
