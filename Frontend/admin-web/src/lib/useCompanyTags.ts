import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { callApi } from './apiClient'
import type { CompanyTag, CompanyTagLink, CompanyTagsOverview } from './types'

export const COMPANY_TAGS_ENDPOINT = 'api_company_tags.php'
export const COMPANY_TAGS_KEY = ['company-tags']

export interface AssignedTag {
  tag: CompanyTag
  link: CompanyTagLink
}

/** Une réponse inattendue (panne, ancienne version du serveur) ne doit jamais faire tomber l'écran. */
function safeOverview(data: unknown): CompanyTagsOverview {
  const value = data as Partial<CompanyTagsOverview> | null | undefined
  return { tags: Array.isArray(value?.tags) ? value.tags : [], links: Array.isArray(value?.links) ? value.links : [], exclusions: Array.isArray(value?.exclusions) ? value.exclusions : [] }
}

/** Les étiquettes posées sur une société, dans l'ordre du catalogue. */
export function assignedTags(overview: CompanyTagsOverview, companyId: number): AssignedTag[] {
  const links = new Map(overview.links.filter((l) => l.company_id === companyId).map((l) => [l.tag_id, l]))
  return overview.tags.flatMap((tag) => {
    const link = links.get(tag.id)
    return link ? [{ tag, link }] : []
  })
}

/** Tout le classement en un appel (une cinquantaine de sociétés) : partagé par le bandeau, la page des guides et le dossier. */
export function useCompanyTags() {
  const query = useQuery({
    queryKey: COMPANY_TAGS_KEY,
    queryFn: () => callApi<CompanyTagsOverview>(COMPANY_TAGS_ENDPOINT, 'overview', {}),
    staleTime: 5 * 60 * 1000,
  })
  const overview = useMemo(() => safeOverview(query.data), [query.data])
  return { ...query, overview }
}
