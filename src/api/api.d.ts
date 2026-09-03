import { ExtractRPCFromHandler } from "../backend/types/utility";
import * as articleVotePOSTHandler from "../backend/router/article/vote/POST";
import * as articleVotesGETHandler from "../backend/router/article/votes/GET";
import * as projectTopGETHandler from "../backend/router/project/top/GET";

export type ApiRouter = {
    article: {
        vote: {
            POST: ExtractRPCFromHandler<articleVotePOSTHandler.Handle>;
        };
        votes: {
            GET: ExtractRPCFromHandler<articleVotesGETHandler.Handle>;
        };
    };
    project: {
        top: {
            GET: ExtractRPCFromHandler<projectTopGETHandler.Handle>;
        };
    };
};
