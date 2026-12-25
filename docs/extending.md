# Adding to Lifeweave

## A measurement

1. Add `config/metrics/<id>.json`. Copy a neighbour.
2. Add an adapter in `tools/pipeline/lifeweave_pipeline/adapters/` that returns `{ISO3: points(years, values, quality)}`.
3. Name both under `sources` and `adapters` in `config/pipeline.yaml`.
4. Import the JSON in `packages/domain/src/config/index.ts`.
5. `make data`

The picker, colours, inspector, list and checks pick it up. Income per person was added this way.

## A feature

1. Write one module in `packages/features/src/modules/` with `defineFeature({...})`.
2. List it in `registry.ts` and switch it on in `config/features.json`.

```tsx
export const birthday = defineFeature<{ open: boolean }>({
  id: "birthday",
  title: "Born the same year",
  placement: "you",                       // a card in the visitor's own panel
  initial: { open: false },
  scene: (app, own, ctx) => ({ beads: [] }), // what it adds to the cable
  Panel: ({ ctx, own, set }) => <section>…</section>,
});
```

Give it a `share` codec and its state travels in links. Give it `shareFacts` and it appears on cards.

## An event or a journey

Events are lines in `content/events/*.json`; use astronomical years (1 BCE is 0, 500 BCE is -499). Journeys are files in `config/journeys/`, imported in `domain/src/config/content.ts`. Tests check that every place and link exists.

## The larger steps

| Step | What changes | What does not |
|---|---|---|
| Months | A finer `finestStepYears`, monthly adapters, one row in `RESOLUTIONS` | Renderer, format, features |
| 200,000 years | `firstYear`, `rootSpanYears`, an early population source | Renderer; the shader works relative to the window, so precision holds |
| States and cities | Deeper region paths, more entries in `regionGroups`, one more level in `helix.ts` | Format, colour, features |
| Forecasts | A `ForecastProvider`, a layer beyond the open end | Everything about the past |
| Native app | A reader for `docs/lwt-format.md`, the maths checked with `vectors.json` | Packs, config, content |
| Gallery | A feature module with its own store | The rest stays static |
