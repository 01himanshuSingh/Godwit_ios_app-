export type {
  TravellerDocKind,
  TravellerDocFile,
  AddTravellerPassportInput,
  AddTravellerVisaInput,
  TravellerDocSummary,
  AddTravellerDocResult,
} from './travellerDocsTypes';

export { mapTravellerDocsErrorToMessage } from './mapTravellerDocsError';

export {
  TravellerDocsApi,
  listTravellerTravelDocs,
  addTravellerPassport,
  addTravellerVisa,
  createTravellerDocRequestId,
} from './travellerDocsApi';
