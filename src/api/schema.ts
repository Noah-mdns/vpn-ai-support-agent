import { z } from "zod";

export const DiagnoseRequestSchema = z.object({
  ticketId: z.string().min(1),
  feedbackText: z.string().min(1),
  appVersion: z.string().optional(),
  os: z.string().optional(),
  regionHint: z.string().optional()
});

export const DiagnoseReplySchema = z.object({
  feedbackText: z.string().min(1).optional(),
  appVersion: z.string().min(1).optional(),
  os: z.string().min(1).optional(),
  regionHint: z.string().min(1).optional()
});

export type DiagnoseRequest = z.infer<typeof DiagnoseRequestSchema>;
export type DiagnoseReply = z.infer<typeof DiagnoseReplySchema>;
