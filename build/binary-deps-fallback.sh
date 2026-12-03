#!/bin/bash
# The CI fallback for the binary dependencies that getDependencies-windows.sh downloads from
# build.palaso.org (TeamCity). .github/actions/bloom-setup always downloads them afresh, because most
# are TeamCity's latest.lastSuccessful and a cached copy must never stand in for a download that
# works. When the download succeeds, "save" copies the downloaded files into a folder that the action
# saves to the GitHub Actions cache. When it fails (a 502, a download cut off part way), the action
# restores the newest such folder and "restore" puts back each file that is missing, so that one
# night's TeamCity outage does not cost the nightly its tests.
#
# Usage: binary-deps-fallback.sh save <folder>
#        binary-deps-fallback.sh restore <folder> [<cache key it came from>]
#
# The files are the destinations of getDependencies-windows.sh's copy_auto lines, read from that
# script, so a dependency added there is saved here too. Only the downloads are kept, not what is
# unzipped from them: after a restore, run getDependencies-windows.sh -o to unzip and check them.

set -e

if [ "$#" -lt 2 ]
then
	echo "Usage: $0 save|restore <folder> [<cache key>]" >&2
	exit 2
fi
mode=$1
store=$2
key=${3:-}
if type -P cygpath > /dev/null
then
	store=$(cygpath -u "$store")
fi

cd "$(dirname "$0")"

# Each destination is written "../<path within the repository>".
mapfile -t destinations < <(awk '/^copy_auto /{ print $3 }' getDependencies-windows.sh)
if [ ${#destinations[@]} -eq 0 ]
then
	echo "::error::found no copy_auto lines in build/getDependencies-windows.sh" >&2
	exit 1
fi

case "$mode" in
	save)
		rm -rf "$store"
		for destination in "${destinations[@]}"
		do
			if [ ! -s "$destination" ]
			then
				echo "::error::cannot save the binary dependencies: ${destination#../} is not on disk" >&2
				exit 1
			fi
			mkdir -p "$store/$(dirname "${destination#../}")"
			cp -p "$destination" "$store/${destination#../}"
		done
		echo "Saved ${#destinations[@]} binary dependencies to $store ($(du -sh "$store" | cut -f1))."
	;;
	restore)
		used=()
		for destination in "${destinations[@]}"
		do
			# A file on disk now was downloaded during this run, so it is newer than the cached copy.
			if [ -s "$destination" ]
			then
				continue
			fi
			if [ ! -s "$store/${destination#../}" ]
			then
				echo "::error::${destination#../} did not download, and the cache ($key) has no copy of it" >&2
				exit 1
			fi
			mkdir -p "$(dirname "$destination")"
			cp -p "$store/${destination#../}" "$destination"
			used+=("${destination#../}")
		done
		echo "::warning title=Cached binary dependencies::Downloading from build.palaso.org failed, so ${#used[@]} of ${#destinations[@]} binary dependencies come from the copy that an earlier run saved to the cache ($key): ${used[*]}"
	;;
	*)
		echo "Usage: $0 save|restore <folder> [<cache key>]" >&2
		exit 2
	;;
esac
