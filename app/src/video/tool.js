// export_video's schema (video/index.js runs it in the tab; server/mcp.js lists it and writes the files): its own file,
// so the server reads it without loading the studio's modules.

export const TOOL = {
  name: 'export_video',
  description: `Write a music video's makings to a folder on this machine: mix.wav (from bar 1), footage/ (each filmed take that plays, whole) and cut.json (sections, shots' films and times, a first cut; film second = src + song second - from). render: true also renders first-cut.mp4 (real time). to: a folder (default ~/Downloads/Overdub videos/<song>/).`,
  input_schema: {
    type: 'object',
    properties: {
      to: { type: 'string' },
      render: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Export the music video', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};
