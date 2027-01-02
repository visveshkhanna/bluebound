export interface SurveyIndex {
  latitude: number
  longitude: number
  entries: string[]
  credits: string[]
  fish: string[]
  life: string[]
  boat: boolean
  turtles?: string[]
  grazers?: string[]
  rays: boolean
  stingrays: boolean
  offshore: boolean
  lions: boolean
  sharks: boolean
  grayWhale: boolean
  hunter?: string
}

declare const __SITES__: Record<string, SurveyIndex>
export const surveys = __SITES__
