import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export function useProjects() {
  return useQuery({ queryKey: ["projects"], queryFn: () => api.projects(), staleTime: 60_000 });
}

export function useProjectNames(): Map<string, string> {
  const { data } = useProjects();
  return new Map((data?.data ?? []).map((p) => [p.id, p.name]));
}

export function ProjectSelect(props: { value: string; onChange: (v: string) => void }) {
  const { data } = useProjects();
  return (
    <select value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label="Project">
      <option value="">All projects</option>
      {(data?.data ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}
