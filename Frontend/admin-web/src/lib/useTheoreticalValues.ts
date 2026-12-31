import { useQuery } from '@tanstack/react-query'
import { fetchTheoreticalValues } from './theoreticalValue'

export function useTheoreticalValues() {
  return useQuery({ queryKey: ['theoretical-values'], queryFn: fetchTheoreticalValues, staleTime: 5 * 60_000 })
}
