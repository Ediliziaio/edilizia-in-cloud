import { BookOpen } from "lucide-react";
import GuideContenuto from "@/components/guide/GuideContenuto";

export default function GuidePage() {
  return (
    <div className="mx-auto w-full max-w-[108rem] space-y-4">
      <header className="flex items-center gap-2">
        <BookOpen aria-hidden className="h-5 w-5 text-orange-700 dark:text-orange-300" />
        <h1 className="text-xl font-bold">Guide e video</h1>
      </header>
      <GuideContenuto />
    </div>
  );
}
