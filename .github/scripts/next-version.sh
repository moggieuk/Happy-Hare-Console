#!/usr/bin/env sh
# Happy Hare Console
# Next release version
#
# Copyright (C) 2022-2026  moggieuk#6538 (discord)
#                          moggieuk@hotmail.com
#
# Goal: The version the next release is given, from the tags there are (one a line on stdin)
#
# (\_/)
# ( *,*)
# (")_(") Happy Hare Ready
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
#   beta               the next pre-release of the patch after the last stable release: v1.0.4-beta.3
#   patch|minor|major  the stable release after the last one
kind=${1:-beta}
tags=$(cat)
last=$(echo "${tags}" | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -t. -k1.2,1n -k2,2n -k3,3n | tail -n 1)
IFS=. read -r major minor patch <<VERSION
${last:-v0.0.0}
VERSION
major=${major#v}
case ${kind} in
major) major=$((major + 1)) minor=0 patch=0 ;;
minor) minor=$((minor + 1)) patch=0 ;;
patch | beta) patch=$((patch + 1)) ;;
*) echo "Usage: $0 beta|patch|minor|major" >&2; exit 1 ;;
esac
version="v${major}.${minor}.${patch}"
if [ "${kind}" = beta ]; then
    count=$(echo "${tags}" | sed -n "s/^${version}-beta\.\([0-9]\{1,\}\)$/\1/p" | sort -n | tail -n 1)
    version="${version}-beta.$((${count:-0} + 1))"
fi
echo "${version}"
