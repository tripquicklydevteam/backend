#!/usr/bin/env bash
# Update the UAT server from GitHub — same as ./deploy/deploy.sh --env uat (see that file and docs/DEPLOYMENT.md).
exec "$(dirname "$0")/deploy.sh" --env uat "$@"
