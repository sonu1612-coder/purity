import { z } from "zod";
import {
  getSessionCookieName,
  getSessionCookieOptions,
} from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { analyzeIngredientTextLabel, scanPackageLabel } from "./label-enrichment";

const labelImageInput = z.object({
  imageBase64: z.string().min(1).max(5_600_000),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
});

const labelTextInput = z.object({
  ingredientsText: z.string().min(1).max(8000),
  productName: z.string().max(140).optional(),
});

export const appRouter = router({
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(getSessionCookieName(ctx.req), {
        ...cookieOptions,
        maxAge: -1,
      });
      return {
        success: true,
      } as const;
    }),
  }),
  label: router({
    scan: publicProcedure.input(labelImageInput).mutation(({ ctx, input }) =>
      scanPackageLabel(input, ctx.req.ip ?? "unknown"),
    ),
    analyzeText: publicProcedure.input(labelTextInput).mutation(({ ctx, input }) =>
      analyzeIngredientTextLabel(input, ctx.req.ip ?? "unknown"),
    ),
  }),
});

export type AppRouter = typeof appRouter;
