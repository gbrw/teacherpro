-- The platform no longer offers a second round: a student who fails any subject fails. Existing schools and new ones
-- use a limit of zero; grade books keep any second-round columns already recorded, but no new ones are offered.
ALTER TABLE workspaces ALTER COLUMN second_round_max_subjects SET DEFAULT 0;
GRANT teacherpro_bootstrap TO CURRENT_USER;
UPDATE workspaces SET second_round_max_subjects=0 WHERE second_round_max_subjects<>0;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;
