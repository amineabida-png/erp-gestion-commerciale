import { notFound } from "next/navigation";
import { Inbox, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";

// Living catalogue of the UI primitives (development only — 404 in production).
// Sample texts are design placeholders, not business data.
export default function DesignPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <PageHeader title="Design system" description="Primitives, variantes et états" actions={<><LocaleSwitcher /><ThemeToggle /></>} />
      <Card>
        <CardHeader title="Button" />
        <CardBody className="flex flex-wrap gap-3">
          <Button><Plus className="h-4 w-4" aria-hidden />Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button>
          <Button loading>Loading</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Badge" />
        <CardBody className="flex flex-wrap gap-2">
          {(["neutral", "accent", "success", "warning", "danger", "info"] as const).map((t) => <Badge key={t} tone={t}>{t}</Badge>)}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Form" />
        <CardBody className="grid gap-4 md:grid-cols-2">
          <FormField id="d1" label="Champ" help="Texte d'aide" required>{(p) => <Input {...p} placeholder="Placeholder" />}</FormField>
          <FormField id="d2" label="Champ en erreur" errors={["Message d'erreur"]}>{(p) => <Input {...p} defaultValue="Valeur" />}</FormField>
          <FormField id="d3" label="Liste">{(p) => <Select {...p}><option>Option A</option><option>Option B</option></Select>}</FormField>
          <FormField id="d4" label="Désactivé">{(p) => <Input {...p} disabled defaultValue="Lecture seule" />}</FormField>
          <FormField id="d5" label="Zone de texte">{(p) => <Textarea {...p} />}</FormField>
          <div className="pt-6"><Checkbox label="Case à cocher" /></div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Table" />
        <Table>
          <thead><tr><Th>Colonne</Th><Th>Statut</Th><Th className="text-end">Montant</Th></tr></thead>
          <tbody>
            <Tr><Td>Ligne A</Td><Td><Badge tone="success">success</Badge></Td><Td className="text-end tabular-nums">1.234,50</Td></Tr>
            <Tr><Td>Ligne B</Td><Td><Badge tone="warning">warning</Badge></Td><Td className="text-end tabular-nums">99,00</Td></Tr>
          </tbody>
        </Table>
      </Card>
      <EmptyState icon={<Inbox className="h-8 w-8" />} title="État vide" description="Description de l'état vide" action={<Button size="sm">Action</Button>} />
    </div>
  );
}
