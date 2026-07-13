import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import type { CSSProperties } from "react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      richColors={false}
      expand
      visibleToasts={6}
      closeButton
      duration={5000}
      icons={{
        success: <CircleCheckIcon className="size-5 text-emerald-400" />,
        info: <InfoIcon className="size-5 text-blue-400" />,
        warning: <TriangleAlertIcon className="size-5 text-amber-400" />,
        error: <OctagonXIcon className="size-5 text-rose-400" />,
        loading: <Loader2Icon className="size-5 text-indigo-400 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group pointer-events-auto rounded-[1.25rem] border border-white/10 bg-[#0d1117]/80 backdrop-blur-2xl text-slate-100 shadow-[0_20px_50px_rgba(0,0,0,0.5)] p-0 overflow-hidden transition-all duration-300",
          content: "px-5 py-4 flex items-center gap-4",
          title: "text-[14px] font-bold tracking-tight text-white",
          description: "mt-0.5 text-[12px] font-medium text-slate-400 leading-relaxed",
          icon: "shrink-0",
          closeButton:
            "border border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors !opacity-100",
          actionButton:
            "border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20 transition-all font-bold px-3 py-1.5 rounded-lg",
          cancelButton:
            "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition-all px-3 py-1.5 rounded-lg",
          success:
            "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:bg-emerald-500",
          error:
            "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:bg-rose-500",
          warning:
            "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:bg-amber-500",
          info:
            "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:bg-blue-500",
          loading:
            "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:bg-indigo-500",
        },
      }}
      style={
        {
          "--normal-bg": "rgba(13, 17, 23, 0.8)",
          "--normal-text": "#fff",
          "--normal-border": "rgba(255, 255, 255, 0.1)",
          "--border-radius": "1.25rem",
        } as CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
