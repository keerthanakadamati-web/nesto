import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PasswordField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false);
  return <div><label className="block"><span className="text-sm font-medium text-muted-foreground">{label}</span><div className="relative mt-1.5"><input {...props} type={visible ? "text" : "password"} className="w-full rounded-2xl bg-muted py-3 pl-4 pr-14 text-base text-foreground ring-1 ring-input outline-none focus:ring-2 focus:ring-ring" /><Button type="button" variant="ghost" size="icon" className="absolute right-2 top-1/2 -translate-y-1/2" aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} title={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</Button></div></label></div>;
}