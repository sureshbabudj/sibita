import { useQuery } from "@tanstack/react-query";
import { FilterSelect } from "@/components/FilterSelect";
import { api } from "@/lib/api";

export function AssigneeFilter({
  projectId,
  value,
  onChange,
}: {
  projectId: number | null;
  value: string;
  onChange: (value: string) => void;
}) {
  const { data } = useQuery({
    queryKey: ["assignees", projectId],
    queryFn: () => api.listAssignees(projectId),
  });

  return (
    <FilterSelect
      label="Assignee"
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: "Anyone" },
        ...(data ?? []).map((u) => ({ value: String(u.id), label: u.username })),
      ]}
    />
  );
}
