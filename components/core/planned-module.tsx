import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import type { ResolvedModule } from "@/modules/types";

export function PlannedModule({ module, context }: { module: ResolvedModule; context?: string }) {
  const Icon = module.icon;
  return (
    <>
      <PageHeader eyebrow={context ?? "Module"} title={module.name} />
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <span className="rounded-2xl bg-muted p-4 text-primary">
          <Icon className="h-7 w-7" />
        </span>
        <p className="mt-5 text-xl font-bold text-foreground">Coming soon</p>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">{module.description}</p>
      </Card>
    </>
  );
}
