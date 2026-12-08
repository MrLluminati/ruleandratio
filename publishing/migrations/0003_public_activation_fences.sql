-- PUBLIC D1 ONLY. Random public revision IDs, never private staff/document IDs.
-- Activation and cancellation compete for the same immutable fence.
CREATE TABLE public_activation_fences (
 revision_id TEXT PRIMARY KEY CHECK(length(revision_id)=36),
 disposition TEXT NOT NULL CHECK(disposition IN ('activated','cancelled')),
 created_at INTEGER NOT NULL CHECK(created_at>0)
);
CREATE TRIGGER public_activation_fence_insert BEFORE INSERT ON public_activation_fences WHEN EXISTS(SELECT 1 FROM public_activation_fences WHERE revision_id=NEW.revision_id) BEGIN SELECT RAISE(ABORT,'Activation fence already exists'); END;
CREATE TRIGGER public_activation_fence_update BEFORE UPDATE ON public_activation_fences BEGIN SELECT RAISE(ABORT,'Activation fence is immutable'); END;
CREATE TRIGGER public_activation_fence_delete BEFORE DELETE ON public_activation_fences BEGIN SELECT RAISE(ABORT,'Activation fence is retained'); END;
