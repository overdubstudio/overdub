// export_video's schema (video/index.js runs it in the tab; server/mcp.js lists it and writes the files): its own file,
// so the server reads it without loading the studio's modules.

export const TOOL = {
  name: 'export_video',
  description: `Write the makings of a music video to a folder on this machine: mix.wav (the song from bar 1), footage/ (each filmed take that plays, whole) and cut.json (the sections, each shot's film and times, a first cut; film second = src + song second - from). render: true also renders the first cut in the studio, first-cut.mp4 (real time, as long as the song). to: a folder (default ~/Downloads/Overdub videos/<song>/).`,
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
