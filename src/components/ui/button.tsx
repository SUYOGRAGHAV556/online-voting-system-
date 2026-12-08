import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#2457F5] text-white shadow-sm hover:bg-[#1747e5]",
        outline: "border-[#e7eaf0] bg-white text-[#0B1F4D] hover:bg-slate-50",
        ghost: "border-transparent bg-transparent text-[#0B1F4D] hover:bg-slate-100",
        destructive: "border-transparent bg-[#C93434] text-white hover:bg-red-700",
      },
      size: {
        default: "min-h-11 px-4",
        sm: "min-h-9 rounded-lg px-3 text-xs",
        lg: "min-h-12 px-5",
        icon: "h-11 w-11 p-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
