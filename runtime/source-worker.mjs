import {runSourceRequest} from "./source-request.mjs";
import {runLibraryProfileRequest} from "./library-profile-request.mjs";
self.onmessage = async ({data}) => {
  const run = data.profile === undefined ? runSourceRequest : runLibraryProfileRequest;
  self.postMessage(await run(data));
};
