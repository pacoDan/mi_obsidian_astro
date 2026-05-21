import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const notes = defineCollection({
  loader: glob({
    pattern: "**/*.md",
    base: "./src/content/notes",
  }),
  // Schema vacío - acepta cualquier archivo sin frontmatter
  schema: z.any(),
});

export const collections = { notes };
